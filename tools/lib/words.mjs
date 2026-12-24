// One definition of "a word", shared by the data build, the app and the listening rule.
export const tokens = (line) => line.split(/(?<=[\s—–])|(?<=-{2,})/).map((t) => t.trim()).filter(Boolean);
export const bare = (token) => token.normalize('NFC').replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
