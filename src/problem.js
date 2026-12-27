/** Something to tell the user in one sentence, without a stack trace. */
export class Problem extends Error {
  constructor(message, code = "failed") {
    super(message);
    this.code = code;
  }
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
