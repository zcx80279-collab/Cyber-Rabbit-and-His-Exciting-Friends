---
name: memory-first-pass-manual
description: 제미나이가 자동으로 하는 1차 분류를 다른 AI가 수동으로 대신한다. 사용자가 "1차 분류해"라고 하거나 제미나이를 쓸 수 없을 때 실행한다.
---

# 1차 분류 (수동)

제미나이 자동 분류와 같은 일을 한다. **아직 처리하지 않은 기록만** 처리하고 처리 위치를 갱신한다.
기억 추가와 충돌 등록만 하며, 기존 기억은 수정하거나 삭제하지 않는다.

도구: `node "D:\OS 중앙통제실\스킬\공용도구\memory-tool.mjs" <명령>`

## 순서
1. `pending`을 실행한다. 결과에는 `upto`, `existingKeys`, `records`(최대 20건)가 있다.
2. `records`가 비어 있으면 "처리할 기록 없음"만 알리고 끝낸다.
3. 다음 업무에 다시 쓸 가치가 있는 것만 뽑는다. 없으면 `memories`는 빈 배열로 둔다.
4. `pending`이 준 `upto`를 **그대로** 넣은 JSON을 만들어 `add <파일>`을 실행한다.
5. 처리·추가·충돌 건수를 한글로 짧게 보고한다. 남은 기록이 있으면 알린다.

```json
{"by":"claude","upto":{"2026-12.jsonl":5},"memories":[
 {"type":"rule","project":"common","key":"report.language","text":"업무 보고는 한글로 작성한다.","sources":["ev_..."]}
]}
```

## 기준
`..\기억분류\SKILL.md`의 "기준"을 그대로 따른다. rule은 kind가 instruction 또는 decision인 기록에서만 만든다.

## 주의
앱이 열려 있으면 제미나이 자동 분류가 동시에 돌 수 있다. 같은 기록을 두 번 분류할 수 있으니,
시작 전에 `중앙 데이터베이스\부가정보\classifier.off` 빈 파일을 만들고 끝나면 지운다.
원래 있던 `classifier.off`는 지우지 않는다.
