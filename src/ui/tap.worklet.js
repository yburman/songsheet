// Hands over the tab's sound as plain samples, in pieces of about 50 ms.
const SIZE = 2048;
registerProcessor("tap", class extends AudioWorkletProcessor {
  left = new Float32Array(SIZE);
  right = new Float32Array(SIZE);
  at = 0;
  process([input]) {
    if (!input.length) return true;
    this.left.set(input[0], this.at);
    this.right.set(input[1] ?? input[0], this.at);
    this.at += input[0].length;
    if (this.at >= SIZE) {
      this.port.postMessage([this.left, this.right], [this.left.buffer, this.right.buffer]);
      this.left = new Float32Array(SIZE);
      this.right = new Float32Array(SIZE);
      this.at = 0;
    }
    return true;
  }
});
