declare module 'escape-path-with-spaces';
declare module 'shell-path';

// Ambient var covers both the legacy Obsidian global and globalThis.app in tests.
// eslint-disable-next-line no-var
declare var app: import('obsidian').App;
