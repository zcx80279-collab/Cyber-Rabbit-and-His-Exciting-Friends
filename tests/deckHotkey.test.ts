import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hotkeyFromEvent, parseTypedHotkey, type HotkeyEventLike} from '../src/utils/deckHotkey';

const press = (key: string, code: string, mods: Partial<HotkeyEventLike> = {}): HotkeyEventLike =>
  ({key, code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods});

test('pressed keys become names the Windows input script understands', () => {
  assert.equal(hotkeyFromEvent(press('s', 'KeyS', {ctrlKey: true})).keys, 'Ctrl + S');
  assert.equal(hotkeyFromEvent(press('!', 'Digit1', {ctrlKey: true, shiftKey: true})).keys, 'Ctrl + Shift + 1');
  assert.equal(hotkeyFromEvent(press('ㄴ', 'KeyS', {ctrlKey: true})).keys, 'Ctrl + S');
  assert.equal(hotkeyFromEvent(press('Escape', 'Escape')).keys, 'Esc');
  assert.equal(hotkeyFromEvent(press('ArrowLeft', 'ArrowLeft', {altKey: true})).keys, 'Alt + Left');
  assert.equal(hotkeyFromEvent(press('F13', 'F13')).keys, 'F13');
  assert.equal(hotkeyFromEvent(press('Shift', 'ShiftLeft', {ctrlKey: true, shiftKey: true})).keys, 'Ctrl + Shift');
  assert.equal(hotkeyFromEvent(press('End', 'Numpad1')).keys, 'End');
});

test('unsupported keys are rejected with a reason', () => {
  assert.match(hotkeyFromEvent(press('-', 'Minus', {ctrlKey: true})).error!, /지원하지 않는/);
  assert.match(hotkeyFromEvent(press('+', 'NumpadAdd')).error!, /지원하지 않는/);
  assert.match(hotkeyFromEvent(press('HangulMode', 'AltRight')).error!, /한\/영/);
});

test('typed hotkeys are normalized and validated', () => {
  assert.equal(parseTypedHotkey('alt+tab').keys, 'Alt + Tab');
  assert.equal(parseTypedHotkey('win + l').keys, 'Win + L');
  assert.match(parseTypedHotkey('ctrl + =').error!, /지원하지 않는/);
  assert.match(parseTypedHotkey('Ctrl+Alt+Shift+Win+A+B').error!, /5개/);
  assert.match(parseTypedHotkey('  ').error!, /입력/);
});
