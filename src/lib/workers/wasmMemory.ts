const PAGES_PER_GB = 16384;

/**
 * ONNX Runtime asks for a shared memory that may grow to 4 GB, and iOS sets that much address space
 * aside up front or refuses outright. Ask for less, and for less again while the answer is no.
 */
export function capWasmMemory(gigabytes = [2, 1.5, 1]): void {
  const Real = WebAssembly.Memory;
  WebAssembly.Memory = new Proxy(Real, {
    construct(target, [wanted]: [WebAssembly.MemoryDescriptor]) {
      let refused: unknown;
      for (const gb of gigabytes) {
        const maximum = Math.min(wanted.maximum ?? Infinity, gb * PAGES_PER_GB);
        try {
          return new target({ ...wanted, maximum });
        } catch (e) {
          refused = e;
        }
      }
      throw refused;
    },
  });
}
