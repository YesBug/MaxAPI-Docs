const fs = require("node:fs");
const path = require("node:path");
const { enrichOpenApi } = require("./enrich-openapi");

const source = process.argv[2];
const output = process.argv[3] || "api-reference/openapi.json";

if (!source) {
  throw new Error("Usage: node scripts/prepare-openapi.js <source> [output]");
}

const document = JSON.parse(fs.readFileSync(source, "utf8"));

// Some exported schemas use JSON Schema's `type: null`, which OpenAPI 3.0
// does not accept. Preserve the intent using OpenAPI 3.0's `nullable` flag.
function normalizeOpenApi30(value) {
  if (Array.isArray(value)) {
    value.forEach(normalizeOpenApi30);
    return;
  }

  if (!value || typeof value !== "object") return;

  if (value.type === "null") {
    value.type = "string";
    value.nullable = true;
  }

  for (const child of Object.values(value)) {
    normalizeOpenApi30(child);
  }
}

normalizeOpenApi30(document);

// Provider response examples can contain signed asset URLs whose query
// parameters resemble live cloud credentials. Never publish those values.
function redactCredentialPatterns(value, parentKey = "") {
  if (typeof value === "string") {
    if (/^(?:api[-_]?key|access[-_]?token|access[-_]?key|secret|authorization|token)$/i.test(parentKey)) {
      return /^Bearer\s/i.test(value) ? "Bearer YOUR_API_KEY" : "YOUR_API_KEY";
    }

    return value
      .replace(/LTAI[A-Za-z0-9]{12,}/g, "ALIYUN_ACCESS_KEY_ID")
      .replace(/(?:AKIA|ASIA)[A-Z0-9]{16}/g, "AWS_ACCESS_KEY_ID")
      .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, "YOUR_API_KEY")
      .replace(/\bmx-[A-Za-z0-9_-]{16,}\b/g, "YOUR_API_KEY")
      .replace(
        /Bearer\s+[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        "Bearer YOUR_API_KEY",
      )
      .replace(
        /([?&](?:access[_-]?key|api[_-]?key|token|secret|signature|credential|x-amz-signature|x-amz-credential)=)[^&#\s"']+/gi,
        "$1REDACTED",
      );
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      value[index] = redactCredentialPatterns(value[index]);
    }
    return value;
  }

  if (value && typeof value === "object") {
    const parameterName = typeof value.name === "string" ? value.name : "";
    const originalExample = typeof value.example === "string"
      ? value.example
      : value.schema && typeof value.schema.example === "string"
        ? value.schema.example
        : "";
    const authorizationUsesBearer = /^Bearer\s/i.test(originalExample);

    for (const [key, child] of Object.entries(value)) {
      value[key] = redactCredentialPatterns(child, key);
    }

    if (
      value.in === "header" &&
      /^(?:authorization|api[-_]?key|x-api-key|access[-_]?token|access[-_]?secret|token)$/i.test(parameterName)
    ) {
      const placeholder = parameterName.toLowerCase() === "authorization" && authorizationUsesBearer
        ? "Bearer YOUR_API_KEY"
        : "YOUR_API_KEY";
      if (typeof value.example === "string" && value.example) value.example = placeholder;
      if (value.schema && typeof value.schema.example === "string" && value.schema.example) {
        value.schema.example = placeholder;
      }
    }
  }

  return value;
}

redactCredentialPatterns(document);
enrichOpenApi(document);

// Apifox can export several model-specific examples for the same method and
// route. OpenAPI keeps only one of them, so normalize core shared operations to
// a model-neutral title and category.
const chatCompletions = document.paths?.["/v1/chat/completions"]?.post;
if (chatCompletions) {
  chatCompletions.summary = "聊天补全";
  chatCompletions.description = "使用 OpenAI 兼容的消息格式生成聊天回复。模型支持的参数和能力可能不同，请以控制台中的模型说明为准。";
  chatCompletions.tags = ["模型接口/聊天接口（Chat）"];
}

document.info = {
  ...document.info,
  title: "MaxAPI 模型 API",
  description: "MaxAPI 文本、图像、视频、音频和音乐模型接口。",
};
document.servers = [
  {
    url: "https://api.maxapi.ai",
    description: "MaxAPI 生产环境",
  },
];

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`);
console.log(`Prepared ${output}`);
