import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { commitAndPush, executeRelease, findChangedRepos, forceRelease } from '../server/controlCenter/releaseFlow.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReleaseCommand,
  canExecuteRelease,
  detectProject,
  nextVersion,
  parseVerdict,
  PROJECTS,
  type ReleaseGate,
} from '../server/controlCenter/releaseFlow.ts';
import {
  createAndDispatchWorkOrder,
  grantWorkOrderPermission,
  resetWorkOrderStore,
} from '../server/controlCenter/workOrderService.ts';
import { resetMailboxStore } from '../server/controlCenter/mailboxService.ts';

function fakeGate(overrides: Partial<ReleaseGate> = {}): ReleaseGate {
  return {
    review: async () => ({ pass: true, text: '판정: 통과' }),
    changes: async () => 'diff',
    publish: async () => '저장 완료',
    nextVersion: async () => '1.1.46',
    head: async () => 'abc',
    checkBuild: async () => ({ status: 'published', detail: '1.1.46 릴리스 확인' }),
    ...overrides,
  };
}

async function dispatch(
  gate: ReleaseGate,
  replies: string[],
  assignee: 'claude' | 'antigravity' | 'gpt' = 'antigravity'
) {
  resetWorkOrderStore();
  resetMailboxStore();
  const prompts: string[] = [];
  const result = await createAndDispatchWorkOrder(
    { title: 'OS 버튼 버그 수정', instruction: '사이버 토끼 OS 코드 수정', assignee },
    {
      probeAvailability: async () => ({ [assignee]: { available: true } }),
      executeAgent: async ({ prompt }) => {
        prompts.push(prompt);
        return { ok: true, text: replies[prompts.length - 1] ?? '완료' };
      },
      releaseGate: gate,
    }
  );
  return { ...result, prompts };
}

test('검수 통과 → 커밋·워크 명령 → 빌드 확인 → 승인 대기', async () => {
  const { order, prompts } = await dispatch(fakeGate(), ['수정 완료', '실행 ID 1']);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /version=auto/);
  assert.equal(order.status, 'pending_approval');
  assert.match(order.latestOutput ?? '', /\[토순이 보고\] 빌드 완료/);
});

test('검수에서 이상이면 명령하지 않는다', async () => {
  const gate = fakeGate({ review: async () => ({ pass: false, text: '판정: 이상' }) });
  const { order, prompts } = await dispatch(gate, ['수정 완료']);
  assert.equal(prompts.length, 1);
  assert.match(order.latestOutput ?? '', /명령하지 않았습니다/);
});

test('권한 요청은 토순이 없이 사용자에게, 허락하면 멈춘 단계부터 이어간다', async () => {
  let reviews = 0;
  const gate = fakeGate({
    review: async () => {
      reviews += 1;
      return { pass: true, text: '판정: 통과' };
    },
  });
  const first = await dispatch(gate, ['수정 완료', '[PERMISSION_REQUIRED] push 권한 필요']);
  assert.equal(first.order.status, 'pending_permission');
  let resumed = '';
  const granted = await grantWorkOrderPermission(first.order.id, {
    executeAgent: async ({ prompt }) => {
      resumed = prompt;
      return { ok: true, text: '실행 ID 2' };
    },
    releaseGate: gate,
  });
  assert.match(resumed, /토순이 명령/);
  assert.equal(granted.order?.status, 'pending_approval');
  assert.equal(reviews, 1);
});

test('빌드가 확인되지 않으면 완료로 보고하지 않는다', async () => {
  const gate = fakeGate({ checkBuild: async () => ({ status: 'unconfirmed', detail: '워크 확인 안 됨' }) });
  const { order } = await dispatch(gate, ['수정 완료', '했습니다']);
  assert.match(order.latestOutput ?? '', /빌드 확인 안 됨/);
  assert.doesNotMatch(order.latestOutput ?? '', /빌드 완료/);
});

test('GPT에게는 커밋 명령을 내리지 않는다', async () => {
  const { order, prompts } = await dispatch(fakeGate(), ['수정안'], 'gpt');
  assert.equal(prompts.length, 1);
  assert.match(order.latestOutput ?? '', /인계/);
});

test('프로젝트·버전·판정 판별', () => {
  assert.equal(detectProject('사이버 다이어리 수정')?.id, 'diary');
  assert.equal(detectProject('OS 안의 다이어리 화면')?.id, 'os');
  assert.equal(detectProject('러비톡 오류')?.id, 'lovey');
  assert.equal(detectProject('macOS 문서'), null);
  assert.equal(nextVersion(['x/v1.1.9', 'x/v1.1.45', 'y/v9.0.0'], 'x/v'), '1.1.46');
  assert.equal(parseVerdict('판정: 통과\n근거'), true);
  assert.equal(parseVerdict('판정: 이상\n판정: 통과 아님'), false);
  assert.equal(canExecuteRelease('claude'), true);
  assert.equal(canExecuteRelease('gemini'), false);
  assert.doesNotMatch(buildReleaseCommand(PROJECTS.lovey, null), /gh workflow/);
});

test('고른 작업 대상의 저장소를 작업자에게 못 박고, 기타는 커밋 명령이 없다', async () => {
  for (const project of ['diary', 'etc'] as const) {
    resetWorkOrderStore();
    resetMailboxStore();
    const prompts: string[] = [];
    await createAndDispatchWorkOrder(
      { title: '버그 수정', instruction: '코드 수정', assignee: 'claude', project },
      {
        probeAvailability: async () => ({ claude: { available: true } }),
        executeAgent: async ({ prompt }) => {
          prompts.push(prompt);
          return { ok: true, text: '완료' };
        },
        releaseGate: fakeGate(),
      }
    );
    assert.equal(prompts.length, project === 'etc' ? 1 : 2);
    assert.match(prompts[0], project === 'etc' ? /커밋, push/ : /Magic-Rabbit--K2/);
  }
});

test('통과 기록이 없으면 올리지 않는다', async () => {
  await assert.rejects(executeRelease({} as never, 'none'), /검수를 통과한 기록/);
});

test('커밋만 해 둔 변경까지 main에 올리고 비밀 설정 파일은 남긴다', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
  const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir }).toString().trim();
  try {
    const bare = path.join(root, 'Magic-Rabbit.git');
    git(root, 'init', '-q', '--bare', '-b', 'main', bare);
    const work = path.join(root, 'ws', 'Magic-Rabbit');
    git(root, 'clone', '-q', bare, work);
    git(work, 'config', 'user.email', 't@example.com');
    git(work, 'config', 'user.name', 't');
    fs.mkdirSync(path.join(work, '.private'));
    fs.writeFileSync(path.join(work, '.private', 's.json'), '1');
    fs.writeFileSync(path.join(work, 'a.txt'), '1');
    git(work, 'add', '-A');
    git(work, 'commit', '-qm', 'init');
    git(work, 'push', '-q', 'origin', 'HEAD:main');
    fs.writeFileSync(path.join(work, 'a.txt'), '2');
    git(work, 'commit', '-qam', 'worker');
    fs.writeFileSync(path.join(work, '새 파일.txt'), 'n');
    fs.writeFileSync(path.join(work, '.private', 's.json'), '2');
    const [repo] = await findChangedRepos(PROJECTS.os, [path.join(root, 'ws')]);
    await commitAndPush(repo, 'release');
    assert.equal(git(bare, 'show', 'main:a.txt'), '2');
    assert.equal(git(bare, 'show', 'main:새 파일.txt'), 'n');
    assert.equal(git(bare, 'show', 'main:.private/s.json'), '1');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('forceRelease는 토순이 검수 없이 바로 커밋·워크를 실행한다', async () => {
  let reviews = 0;
  let published = '';
  const gate = fakeGate({
    review: async () => {
      reviews += 1;
      return { pass: false, text: '판정: 이상' };
    },
    publish: async (_project, version) => {
      published = `저장 완료 (${version})`;
      return published;
    },
  });
  const forced = await forceRelease(gate, 'os');
  assert.equal(reviews, 0);
  assert.equal(forced.result, '저장 완료 (1.1.46)');
  assert.equal(forced.release.project, 'os');
  assert.equal(forced.release.version, '1.1.46');
  assert.equal(forced.release.verdict, '판정: 강제 커밋·워크 명령');
});

test('forceRelease는 로컬 변경사항이 없어도(이미 푸시됨) 빌드 없는 프로젝트는 오류 없이 완료한다', async () => {
  const gate = fakeGate({
    changes: async () => '',
  });
  const forced = await forceRelease(gate, 'lovey');
  assert.equal(forced.result, '이미 저장소에 반영되어 있습니다 (추가 커밋 없음)');
  assert.equal(forced.release.project, 'lovey');
  assert.equal(forced.release.verdict, '판정: 강제 커밋·워크 명령');
});

test('작업 폴더가 최신 main보다 뒤처져 있어도 합쳐서 올리고, 충돌이면 알기 쉽게 멈춘다', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-behind-'));
  const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir }).toString().trim();
  const setup = (dir: string) => {
    git(dir, 'config', 'user.email', 't@example.com');
    git(dir, 'config', 'user.name', 't');
  };
  try {
    const bare = path.join(root, 'Magic-Rabbit.git');
    git(root, 'init', '-q', '--bare', '-b', 'main', bare);
    const work = path.join(root, 'ws', 'Magic-Rabbit');
    git(root, 'clone', '-q', bare, work);
    setup(work);
    fs.mkdirSync(path.join(work, '.private'));
    fs.writeFileSync(path.join(work, '.private', 's.json'), '1');
    fs.writeFileSync(path.join(work, 'a.txt'), '1');
    fs.writeFileSync(path.join(work, 'b.txt'), '1');
    git(work, 'add', '-A');
    git(work, 'commit', '-qm', 'init');
    git(work, 'push', '-q', 'origin', 'HEAD:main');

    // 다른 사람이 b.txt를 고쳐 main에 먼저 올린다 → 작업 폴더는 뒤처진다.
    const other = path.join(root, 'other');
    git(root, 'clone', '-q', bare, other);
    setup(other);
    fs.writeFileSync(path.join(other, 'b.txt'), 'other');
    git(other, 'commit', '-qam', 'other');
    git(other, 'push', '-q', 'origin', 'HEAD:main');

    // 작업자는 a.txt만 고쳤고, 추적 중인 비밀 설정 파일도 로컬에서 바뀌어 있다.
    fs.writeFileSync(path.join(work, 'a.txt'), 'worker');
    fs.writeFileSync(path.join(work, '.private', 's.json'), '2');
    const [repo] = await findChangedRepos(PROJECTS.os, [path.join(root, 'ws')]);
    await commitAndPush(repo, 'release');
    assert.equal(git(bare, 'show', 'main:a.txt'), 'worker');
    assert.equal(git(bare, 'show', 'main:b.txt'), 'other');
    assert.equal(git(bare, 'show', 'main:.private/s.json'), '1');
    assert.equal(fs.readFileSync(path.join(work, '.private', 's.json'), 'utf8'), '2');

    // 같은 파일을 서로 고치면 자동으로 합칠 수 없으므로 이유를 알려 주고 작업 폴더를 망가뜨리지 않는다.
    git(other, 'pull', '-q', '--rebase', 'origin', 'main');
    fs.writeFileSync(path.join(other, 'a.txt'), 'conflict');
    git(other, 'commit', '-qam', 'conflict');
    git(other, 'push', '-q', 'origin', 'HEAD:main');
    fs.writeFileSync(path.join(work, 'a.txt'), 'worker2');
    const [repo2] = await findChangedRepos(PROJECTS.os, [path.join(root, 'ws')]);
    await assert.rejects(() => commitAndPush(repo2, 'release2'), /충돌|합치지 못/);
    assert.equal(git(work, 'status', '--porcelain', '--untracked-files=no').includes('UU'), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
