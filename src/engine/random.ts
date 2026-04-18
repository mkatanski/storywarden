export function createSeededRandom(seed: number) {
  let value = seed + 98;

  return () => {
    const x = Math.sin(value++) * 10000;
    return x - Math.floor(x);
  };
}
