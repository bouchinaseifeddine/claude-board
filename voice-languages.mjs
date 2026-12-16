// whisper.cpp language codes for the desktop dictation picker.
export const VOICE_LANGUAGES = [
  ['auto', 'Automatic'],
  ['ar', 'Arabic'],
  ['nl', 'Dutch'],
  ['en', 'English'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['fa', 'Persian'],
  ['pl', 'Polish'],
  ['pt', 'Portuguese'],
  ['es', 'Spanish'],
  ['tr', 'Turkish'],
];

const supportedLanguages = new Set(VOICE_LANGUAGES.map(([code]) => code));

export function whisperArgs({ model, audio, lang, prompt = '', threads }) {
  const language = supportedLanguages.has(lang) ? lang : 'auto';
  const args = ['-m', model, '-f', audio, '-l', language, '-nt', '-np', '-sns',
    '-bs', '5', '-bo', '5', '-t', String(threads)];
  // Prime Whisper with this chat's names and technical terms.
  const vocabulary = String(prompt).replace(/\s+/g, ' ').trim().slice(-600);
  if (vocabulary) args.push('--prompt', vocabulary);
  return args;
}
