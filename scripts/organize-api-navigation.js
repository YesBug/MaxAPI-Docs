const fs = require("node:fs");

const specPath = process.argv[2] || "api-reference/openapi.json";
const docsPath = process.argv[3] || "docs.json";
const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
const docs = JSON.parse(fs.readFileSync(docsPath, "utf8"));

const vendors = [
  ["Google", /谷歌|google|gemini|banana|veo|vertex|aistudio/i],
  ["字节跳动", /豆包|seedance/i],
  ["阿里云", /阿里|wan|z-image/i],
  ["快手可灵", /可灵|kling/i],
  ["Vidu", /vidu/i],
  ["MiniMax", /minimax|hailuo/i],
  ["Midjourney", /midjourney|\bmj\b|insightface/i],
  ["Suno", /suno/i],
  ["Luma AI", /luma/i],
  ["Stability AI", /stable diffusion|stable image|sdxl|\/sd\//i],
  ["Fish Audio", /fish audio|\/fish\//i],
  ["Ideogram", /ideogram/i],
  ["Runway", /runway/i],
  ["MewXAI", /mewx|星月熊/i],
  ["佐糖", /佐糖/i],
  ["PPT 服务", /ppt|文多多|韦尼克/i],
  ["OpenAI", /openai|dall[·-]?e|sora|chat|completions|embeddings|audio/i],
];

const groups = new Map(vendors.map(([name]) => [name, []]));
groups.set("其他与兼容接口", []);

function classifyProvider(method, route, operation) {
  // Explicit vendor namespaces take precedence over names mentioned in
  // descriptions or examples (for example, SD docs may link to Google Drive).
  const namespaceRules = [
    ["Stability AI", /^\/sd\//],
    ["Fish Audio", /^\/fish\//],
    ["Suno", /^\/suno\//],
    ["Luma AI", /^\/luma(?:-vip)?\//],
    ["Midjourney", /^\/(?:mj|mj-fast|mj-relax)\//],
    ["快手可灵", /^\/kling\//],
    ["Runway", /^\/runwayml\//],
    ["Ideogram", /^\/ideogram\//],
    ["MiniMax", /^\/hailuo\//],
    ["字节跳动", /^\/seedance\//],
    ["阿里云", /^\/wan\//],
    ["Google", /^\/(?:vertex|aistudio|veo)\//],
  ];

  for (const [name, pattern] of namespaceRules) {
    if (pattern.test(route)) return name;
  }

  const haystack = [route, operation.summary, operation.description, ...(operation.tags || [])]
    .filter(Boolean)
    .join(" ");

  for (const [name, pattern] of vendors) {
    if (pattern.test(haystack)) return name;
  }

  return "其他与兼容接口";
}

const capabilities = [
  { id: "text", cn: "文本与向量", en: "Text & embeddings", icon: "messages", root: "text" },
  { id: "image", cn: "图像生成与处理", en: "Image generation", icon: "image", root: "images" },
  { id: "video", cn: "视频生成", en: "Video generation", icon: "video", root: "video" },
  { id: "audio", cn: "音频与音乐", en: "Audio & music", icon: "waveform", root: "audio-music" },
  { id: "tools", cn: "工具与 PPT", en: "Tools & presentations", icon: "wrench", root: "tools" },
];

const capabilityGroups = new Map(
  capabilities.map(({ id }) => [
    id,
    new Map([...groups.keys()].map((provider) => [provider, []])),
  ]),
);

function classifyCapability(route, operation, provider) {
  const haystack = [route, operation.summary, operation.description, ...(operation.tags || [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/^\/v1\/(?:chat\/completions|completions|embeddings)$/.test(route)) return "text";
  if (/^\/(?:apps\/ppt|api\/ppt|ppt\/)/.test(route)) return "tools";
  if (
    /^\/(?:suno|fish)\//.test(route) ||
    /^\/v1\/audio\//.test(route) ||
    /^\/ent\/v2\/(?:text2audio|timing2audio|lip-sync)$/.test(route)
  ) return "audio";

  if (
    route === "/v1/videos/{task_id}/content" ||
    /^\/v1beta\/models\/gemini-2\.5-flash-image:generateContent$/.test(route) ||
    /^\/v1\/images\//.test(route) ||
    /^\/sd\//.test(route) ||
    /^\/ideogram\//.test(route) ||
    /^\/api\/tasks\/(?:visual|document)\//.test(route) ||
    /^\/api\/v1\/(?:images|mx)\//.test(route) ||
    /^\/api\/xxx\/xxx$/.test(route) ||
    /^\/mj\//.test(route) ||
    /^\/kling\/v1\/images\//.test(route) ||
    /^\/ent\/v2\/reference2image$/.test(route) ||
    provider === "MewXAI" ||
    provider === "佐糖"
  ) return "image";

  if (
    /video|视频|\/veo\/|\/wan\/|\/kling\/|\/vidu\/|\/hailuo\/|\/luma|\/runwayml\/|\/seedance\/|\/sora\//.test(haystack)
  ) return "video";

  if (/image|图像|图片|绘图|midjourney|ideogram|stable|二维码/.test(haystack)) return "image";
  return "tools";
}

const methods = ["get", "post", "put", "patch", "delete", "head", "options"];
for (const [route, pathItem] of Object.entries(spec.paths || {})) {
  for (const method of methods) {
    const operation = pathItem[method];
    if (!operation || operation["x-hidden"]) continue;
    const provider = classifyProvider(method, route, operation);
    const capability = classifyCapability(route, operation, provider);
    const page = `${method.toUpperCase()} ${route}`;
    groups.get(provider).push(page);
    capabilityGroups.get(capability).get(provider).push(page);
  }
}

const source = specPath.replace(/^\.\//, "");
const englishSource = "en/api-reference/openapi.json";
const englishVendorNames = {
  "阿里云": "Alibaba Cloud",
  "字节跳动": "ByteDance",
  "快手可灵": "Kling AI",
  "佐糖": "PicWish",
  "PPT 服务": "Presentation services",
  "其他与兼容接口": "Other and compatible APIs",
};

function capabilityNavigation({ english = false } = {}) {
  const prefix = english ? "en/" : "";
  return capabilities.map((capability) => {
    const providers = [...capabilityGroups.get(capability.id).entries()]
      .filter(([, pages]) => pages.length > 0)
      .map(([provider, pages]) => ({
        group: english ? englishVendorNames[provider] || provider : provider,
        expanded: false,
        pages,
      }));

    return {
      group: english ? capability.en : capability.cn,
      icon: capability.icon,
      root: `${prefix}api-reference/${capability.root}`,
      expanded: false,
      pages: providers.length === 1 ? providers[0].pages : providers,
    };
  });
}

function tabs({ english = false } = {}) {
  const prefix = english ? "en/" : "";
  const openapi = english ? englishSource : source;
  const useCasePages = [
    "index",
    "openclaw",
    "aider",
    "chatbox",
    "claude-code",
    "cline",
    "codex",
    "continue",
    "cursor",
    "gemini-cli",
    "goamz",
    "immersive-translate",
    "lobechat",
    "roo-code",
    "zed",
  ].map((page) => `${prefix}usercases/${page}`);
  return [
    {
      tab: english ? "Documentation" : "文档",
      icon: "book-open",
      groups: [
        {
          group: english ? "Getting started" : "开始使用",
          pages: [`${prefix}index`, `${prefix}quickstart`, `${prefix}guides/choose-api`],
        },
        {
          group: english ? "Developer guides" : "开发指南",
          pages: [
            `${prefix}guides/authentication`,
            `${prefix}guides/async-tasks`,
            `${prefix}guides/errors`,
          ],
        },
      ],
    },
    {
      tab: "API Reference",
      icon: "square-terminal",
      groups: [
        {
          group: english ? "API overview" : "接口说明",
          pages: [
            `${prefix}api-reference/overview`,
            `${prefix}guides/authentication`,
            `${prefix}guides/async-tasks`,
            `${prefix}guides/errors`,
          ],
        },
        {
          group: english ? "Model APIs" : "模型接口",
          openapi,
          pages: capabilityNavigation({ english }),
        },
      ],
    },
    {
      tab: english ? "Use cases" : "场景示例",
      icon: "lightbulb",
      groups: [
        {
          group: english ? "Use cases" : "场景示例",
          pages: useCasePages,
        },
      ],
    },
  ];
}

docs.navigation = {
  interaction: { drilldown: false },
  languages: [
    {
      language: "cn",
      default: true,
      navbar: {
        links: [
          { label: "模型与价格", href: "https://api.maxapi.ai/modelmak" },
          { label: "控制台", href: "https://api.maxapi.ai" },
        ],
        primary: { type: "button", label: "获取 API Key", href: "https://api.maxapi.ai" },
      },
      tabs: tabs(),
    },
    {
      language: "en",
      navbar: {
        links: [
          { label: "Models & pricing", href: "https://api.maxapi.ai/modelmak" },
          { label: "Console", href: "https://api.maxapi.ai" },
        ],
        primary: { type: "button", label: "Get API key", href: "https://api.maxapi.ai" },
      },
      tabs: tabs({ english: true }),
    },
  ],
};
delete docs.navbar;

const assigned = [...groups.values()].reduce((total, pages) => total + pages.length, 0);
fs.writeFileSync(docsPath, `${JSON.stringify(docs, null, 2)}\n`);
const localizedCapabilityGroups = docs.navigation.languages[0].tabs[1].groups[1].pages;
console.log(`Organized ${assigned} operations into ${localizedCapabilityGroups.length} capability groups per language.`);
for (const group of localizedCapabilityGroups) {
  const operationCount = group.pages.reduce((count, item) => {
    if (typeof item === "string") return count + 1;
    return count + item.pages.length;
  }, 0);
  console.log(`${group.group}: ${operationCount}`);
}
