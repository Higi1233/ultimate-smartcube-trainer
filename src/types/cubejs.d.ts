declare module 'cubejs' {
  class Cube {
    constructor();
    static initSolver(): void;
    static fromString(facelets: string): Cube;
    static inverse(alg: string): string;
    move(alg: string): this;
    asString(): string;
    solve(maxDepth?: number): string;
  }
  export default Cube;
}
