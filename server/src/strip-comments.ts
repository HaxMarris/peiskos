/**
 * The app's own scripts and stylesheets without their comments, which are about a sixth of what
 * they weigh compressed. Only comments with lines to themselves go, and the lines stay (empty), so
 * an error report still names the right one. It doesn't parse the code: scripts/check-client.mjs
 * checks that every script means the same afterwards, which a comment-like line inside a string of
 * several lines would break.
 */
export function withoutComments(code: string) {
  const blank = (found: string) => found.replace(/[^\n]+/g, '');
  return code.replace(/^[ \t]*\/\*(?:(?!\*\/)[\s\S])*\*\/[ \t]*$|^[ \t]*\/\/.*$/gm, blank);
}
