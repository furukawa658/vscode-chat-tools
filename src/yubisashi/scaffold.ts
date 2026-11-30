import { BoundaryPoint } from "./extractor";

export function boundaryScaffold(point: BoundaryPoint): string {
  if (point.source === "csharp") {
    const attributes = point.candidates.map((candidate) => `[InlineData(${candidate.literal}, ${candidate.valid})]`).join("\n");
    return [`[Theory]`, attributes, `public void ${point.subject.replace(/[^A-Za-z0-9_]/g, "_")}_Boundary(object value, bool expectedValid)`, `{`, `    // TODO: call the service or validator with the correctly typed value`, `    // Assert.Equal(expectedValid, result);`, `}`, ""].join("\n");
  }
  const title = point.expression.replaceAll("'", "\\'");
  const cases = point.candidates.map((candidate) => `  [${candidate.literal}, ${candidate.valid}],`).join("\n");
  return [`describe('${title}', () => {`, `  it.each([`, cases, `  ])('handles boundary value %s', (value, expectedValid) => {`, `    // TODO: call the function or schema under test with value`, `    // expect(result).toBe(expectedValid);`, `  });`, `});`, ""].join("\n");
}
