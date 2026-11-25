class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.data = new Float32Array(2048); this.pos = 0; }
  process(inputs) {
    const input = inputs[0] && inputs[0][0]; if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      this.data[this.pos++] = input[i];
      if (this.pos === this.data.length) {
        this.port.postMessage(this.data, [this.data.buffer]);
        this.data = new Float32Array(2048); this.pos = 0;
      }
    }
    return true;
  }
} registerProcessor('sage-capture', Capture);
