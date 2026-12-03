/**
 * Bracket bookkeeping for canonical expressions.
 *
 * The keypad inserts an opening bracket with every function, so the user
 * rarely types the closing one. Rather than refusing `sin(30`, the calculator
 * closes the brackets it is missing when the expression is evaluated, which is
 * what a physical calculator does when you press "=".
 */

import { isLetter } from './tokens';

/** How many brackets are still open at the end of an expression. */
export function countOpenBrackets(expression: string): number {
  let depth = 0;

  for (const character of expression) {
    if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
    }
  }

  return depth > 0 ? depth : 0;
}

/**
 * Closes every bracket the expression is still missing.
 *
 * An expression with more closing than opening brackets is left alone: that is
 * a genuine mistake and the parser reports it.
 */
export function closeOpenBrackets(expression: string): string {
  const missing = countOpenBrackets(expression);
  return missing === 0 ? expression : `${expression}${')'.repeat(missing)}`;
}

/**
 * The position of the innermost open bracket, or -1 when there is none.
 */
export function findOpenBracket(expression: string): number {
  let depth = 0;

  for (let index = expression.length - 1; index >= 0; index -= 1) {
    const character = expression.charAt(index);
    if (character === ')') {
      depth += 1;
    } else if (character === '(') {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }
  }

  return -1;
}

/**
 * Closes the bracket of a function call that is still open.
 *
 * A function key inserts its own opening bracket, so `sin(30` followed by "+"
 * has to read as `sin(30)+` and not as `sin(30+`: the operator belongs outside
 * the function, which is what a physical scientific calculator does.
 *
 * A bracket the user typed themselves is left open, because there the
 * operator is meant to continue the group: `2×(3+` stays as it is.
 */
export function closeFunctionBracket(expression: string): string {
  const position = findOpenBracket(expression);
  if (position < 0) {
    return expression;
  }

  // The bracket belongs to a function when a name comes straight before it.
  if (!isLetter(expression.charAt(position - 1))) {
    return expression;
  }

  return closeOpenBrackets(expression);
}
