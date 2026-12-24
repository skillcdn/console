/**
 * Whether a text places a file by its name, as `![words](name)` or `![words](./name)`: how what is
 * written on the board names a picture that came with it. The pages show the picture there, and a
 * plugin that reads a run's closing words reads the pictures they place (ADR-0259).
 */
export function placesFile(text: string, name: string): boolean {
  return text.includes(`](${name})`) || text.includes(`](./${name})`);
}
