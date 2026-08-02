const fs = require("node:fs");
const { exampleFromMedia, schemaHasDetails } = require("./enrich-openapi");

const specPath = process.argv.find((argument) => !argument.startsWith("--") && argument.endsWith(".json"))
  || "api-reference/openapi.json";
const strict = process.argv.includes("--strict");
const document = JSON.parse(fs.readFileSync(specPath, "utf8"));
const methods = ["get", "post", "put", "patch", "delete", "head", "options"];

function meaningfulExample(media) {
  const example = exampleFromMedia(media);
  if (example === undefined || example === "") return false;
  if (example && typeof example === "object" && Object.keys(example).length === 0) return false;
  return true;
}

function contentIsDocumented(content) {
  return Object.values(content || {}).some((media) => schemaHasDetails(media.schema) || meaningfulExample(media));
}

const operations = [];
const missingRequestSchemas = [];
const missingResponseSchemas = [];
const bodylessMutations = [];
let hidden = 0;

for (const [route, pathItem] of Object.entries(document.paths || {})) {
  for (const method of methods) {
    const operation = pathItem[method];
    if (!operation) continue;
    if (operation["x-hidden"]) {
      hidden += 1;
      continue;
    }

    const label = `${method.toUpperCase()} ${route}`;
    operations.push(label);

    if (operation.requestBody && !contentIsDocumented(operation.requestBody.content)) {
      missingRequestSchemas.push(label);
    }
    if (
      ["post", "put", "patch"].includes(method) &&
      !operation.requestBody &&
      !operation["x-maxapi-no-request-body"]
    ) {
      bodylessMutations.push(label);
    }

    const successResponses = Object.entries(operation.responses || {}).filter(([status]) => /^2/.test(status));
    if (!successResponses.length) {
      missingResponseSchemas.push(`${label} (no 2xx response)`);
      continue;
    }

    const responseIsDocumented = successResponses.some(([, response]) => {
      if (contentIsDocumented(response.content)) return true;
      return !response.content && Boolean(response.description);
    });
    if (!responseIsDocumented && !operation["x-maxapi-no-response-body"]) {
      missingResponseSchemas.push(label);
    }
  }
}

console.log(`OpenAPI coverage: ${operations.length} visible operations (${hidden} hidden incomplete operations)`);
console.log(`Missing request schemas: ${missingRequestSchemas.length}`);
for (const label of missingRequestSchemas) console.log(`  - ${label}`);
console.log(`Mutating operations without request bodies: ${bodylessMutations.length}`);
for (const label of bodylessMutations) console.log(`  - ${label}`);
console.log(`Missing 2xx response schemas: ${missingResponseSchemas.length}`);
for (const label of missingResponseSchemas) console.log(`  - ${label}`);

if (strict && (missingRequestSchemas.length || bodylessMutations.length || missingResponseSchemas.length)) {
  process.exitCode = 1;
}
