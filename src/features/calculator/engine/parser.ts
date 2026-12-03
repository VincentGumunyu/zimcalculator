import { CalculatorError } from './errors';
import { describeToken, tokenize, type FunctionName, type OperatorSymbol, type Token } from './tokens';

/**
 * Abstract syntax tree produced by the parser.
 *
 * `percent` is a separate node rather than an immediate division so the
 * evaluator can apply the conventional calculator meaning of a percentage in
 * an additive context ("200 + 10%" means "200 + 10% of 200").
 */
export type AstNode =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'constant'; readonly name: 'pi' | 'e' }
  | { readonly kind: 'percent'; readonly operand: AstNode }
  | { readonly kind: 'unary'; readonly operator: '+' | '-'; readonly operand: AstNode }
  | {
      readonly kind: 'binary';
      readonly operator: OperatorSymbol;
      readonly left: AstNode;
      readonly right: AstNode;
    }
  | { readonly kind: 'power'; readonly base: AstNode; readonly exponent: AstNode }
  | { readonly kind: 'call'; readonly name: FunctionName; readonly argument: AstNode };

/**
 * Grammar (lowest precedence first):
 *
 *   expression := term   (('+' | '-') term)*
 *   term       := unary  (('×' | '÷') unary)*
 *   unary      := ('+' | '-') unary | power
 *   power      := postfix ('^' unary)?
 *   postfix    := primary ('%' | '²' | '³')*
 *   primary    := number | constant | '(' expression ')' | function '(' expression ')'
 *
 * The power operator binds tighter than a leading minus, so `-2^2` is -4, and
 * it is right associative, so `2^3^2` is 512. That is the convention every
 * scientific calculator uses.
 *
 * This is a hand written recursive-descent parser. It is deliberately used
 * instead of `eval`/`new Function`: no user supplied text is ever executed as
 * JavaScript, only interpreted by these rules.
 */
export function parseExpression(input: string): AstNode {
  return new ExpressionParser(tokenize(input), input).parse();
}

class ExpressionParser {
  private position = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly source: string,
  ) {}

  parse(): AstNode {
    if (this.tokens.length === 0) {
      throw new CalculatorError('EMPTY_EXPRESSION', 'Enter a calculation first.');
    }

    const node = this.parseAdditive();
    const trailing = this.peek();

    if (trailing !== undefined) {
      throw new CalculatorError(
        'INVALID_EXPRESSION',
        `Unable to read "${this.source.slice(trailing.position).trim()}" in this calculation.`,
      );
    }

    return node;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();

    for (;;) {
      const token = this.peek();
      if (token === undefined || token.type !== 'operator') {
        return left;
      }
      if (token.symbol !== '+' && token.symbol !== '-') {
        return left;
      }
      this.position += 1;
      const right = this.parseMultiplicative();
      left = { kind: 'binary', operator: token.symbol, left, right };
    }
  }

  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();

    for (;;) {
      const token = this.peek();
      if (token === undefined || token.type !== 'operator') {
        return left;
      }
      if (token.symbol !== '×' && token.symbol !== '÷') {
        return left;
      }
      this.position += 1;
      const right = this.parseUnary();
      left = { kind: 'binary', operator: token.symbol, left, right };
    }
  }

  private parseUnary(): AstNode {
    const token = this.peek();

    if (token !== undefined && token.type === 'operator' && (token.symbol === '+' || token.symbol === '-')) {
      this.position += 1;
      const operand = this.parseUnary();
      return { kind: 'unary', operator: token.symbol, operand };
    }

    return this.parsePower();
  }

  private parsePower(): AstNode {
    const base = this.parsePostfix();

    const token = this.peek();
    if (token === undefined || token.type !== 'power') {
      return base;
    }

    this.position += 1;
    // The exponent may carry its own sign, and may itself be a power, which is
    // what makes `2^3^2` read from the right.
    const exponent = this.parseUnary();
    return { kind: 'power', base, exponent };
  }

  private parsePostfix(): AstNode {
    let node = this.parsePrimary();

    for (;;) {
      const token = this.peek();
      if (token === undefined) {
        return node;
      }
      if (token.type === 'percent') {
        this.position += 1;
        node = { kind: 'percent', operand: node };
        continue;
      }
      if (token.type === 'square' || token.type === 'cube') {
        this.position += 1;
        const exponent = token.type === 'square' ? 2 : 3;
        node = { kind: 'power', base: node, exponent: { kind: 'number', value: exponent } };
        continue;
      }
      return node;
    }
  }

  private parsePrimary(): AstNode {
    const token = this.peek();

    if (token === undefined) {
      throw new CalculatorError(
        'INVALID_EXPRESSION',
        'This calculation ends with an operator. Add a number to finish it.',
      );
    }

    this.position += 1;

    if (token.type === 'number') {
      const value = Number(token.text);
      if (!Number.isFinite(value)) {
        throw new CalculatorError('INVALID_EXPRESSION', `"${token.text}" is not a valid number.`);
      }
      return { kind: 'number', value };
    }

    if (token.type === 'constant') {
      return { kind: 'constant', name: token.name };
    }

    if (token.type === 'open-bracket') {
      const inner = this.parseAdditive();
      this.expectCloseBracket();
      return inner;
    }

    if (token.type === 'function') {
      this.expectOpenBracket(token.name);
      const argument = this.parseAdditive();
      this.expectCloseBracket();
      return { kind: 'call', name: token.name, argument };
    }

    if (token.type === 'percent') {
      throw new CalculatorError(
        'INVALID_EXPRESSION',
        'A percentage has to follow a number, for example 200×10%.',
      );
    }

    throw new CalculatorError(
      'INVALID_EXPRESSION',
      `"${describeToken(token)}" is missing a number before position ${token.position + 1}.`,
    );
  }

  private expectOpenBracket(name: FunctionName): void {
    const token = this.peek();

    if (token !== undefined && token.type === 'open-bracket') {
      this.position += 1;
      return;
    }

    throw new CalculatorError(
      'INVALID_EXPRESSION',
      `${name} needs brackets, for example ${name}(30).`,
    );
  }

  private expectCloseBracket(): void {
    const token = this.peek();

    if (token !== undefined && token.type === 'close-bracket') {
      this.position += 1;
      return;
    }

    throw new CalculatorError(
      'INVALID_EXPRESSION',
      'This calculation is missing a closing bracket.',
    );
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }
}
