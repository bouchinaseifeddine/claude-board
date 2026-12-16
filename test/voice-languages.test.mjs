import assert from 'node:assert/strict';
import test from 'node:test';
import { VOICE_LANGUAGES, whisperArgs } from '../voice-languages.mjs';

const model = '/fake/model.bin', audio = '/fake/voice clip.wav', threads = 4;
const getLanguage = (lang) => {
  const args = whisperArgs({ model, audio, lang, threads });
  return args[args.indexOf('-l') + 1];
};

test('the picker offers the existing and new Whisper languages', () => {
  const codes = VOICE_LANGUAGES.map(([code]) => code);
  assert.equal(codes[0], 'auto');
  assert.equal(new Set(codes).size, codes.length);
  for (const code of ['en', 'de', 'ar', 'fa', 'fr', 'it', 'nl', 'pl', 'pt', 'es', 'tr']) {
    assert.ok(codes.includes(code), code);
  }
  for (const code of codes) assert.equal(getLanguage(code), code);
});

test('missing or unsupported selections fall back to auto', () => {
  for (const selection of [undefined, null, '', 'en-US', 'unknown']) {
    assert.equal(getLanguage(selection), 'auto');
  }
});

test('model, file, decoding settings and vocabulary still reach whisper-cli', () => {
  assert.deepEqual(whisperArgs({ model, audio, lang: 'fa', threads, prompt: ' Example   Project ' }), [
    '-m', model, '-f', audio, '-l', 'fa', '-nt', '-np', '-sns',
    '-bs', '5', '-bo', '5', '-t', '4', '--prompt', 'Example Project',
  ]);
});
