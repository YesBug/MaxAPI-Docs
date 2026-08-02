function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function schemaHasDetails(schema) {
  if (!schema || typeof schema !== "object") return false;
  if (schema.$ref || schema.oneOf || schema.anyOf || schema.allOf) return true;
  if (schema.type === "object") {
    return Boolean(
      (schema.properties && Object.keys(schema.properties).length > 0) ||
      schema.additionalProperties,
    );
  }
  if (schema.type === "array") return schemaHasDetails(schema.items);
  return Boolean(schema.type);
}

function exampleFromMedia(media) {
  if (Object.prototype.hasOwnProperty.call(media, "example")) return media.example;
  for (const example of Object.values(media.examples || {})) {
    if (example && Object.prototype.hasOwnProperty.call(example, "value")) return example.value;
  }
  return undefined;
}

function inferSchema(example) {
  if (example === null) return { nullable: true };
  if (Array.isArray(example)) {
    const sample = example.find((item) => item !== null);
    return { type: "array", items: sample === undefined ? {} : inferSchema(sample) };
  }

  switch (typeof example) {
    case "boolean":
      return { type: "boolean" };
    case "number":
      return { type: Number.isInteger(example) ? "integer" : "number" };
    case "string": {
      const schema = { type: "string" };
      if (/^https?:\/\//i.test(example)) schema.format = "uri";
      else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(example)) schema.format = "date-time";
      return schema;
    }
    case "object":
      return {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(example).map(([key, value]) => [key, inferSchema(value)]),
        ),
      };
    default:
      return {};
  }
}

function hydrateSchemaFromExample(media) {
  const example = exampleFromMedia(media);
  if (example === undefined || example === "") return;

  // Apifox sometimes exports an object example as text/plain with a string
  // schema. Prefer the structured example so Mintlify can render its fields.
  const schemaContradictsExample =
    example && typeof example === "object" && media.schema?.type === "string";

  if (!schemaHasDetails(media.schema) || schemaContradictsExample) {
    media.schema = inferSchema(example);
    media["x-maxapi-schema-source"] = "example";
  }
}

function hydrateExamples(document) {
  for (const pathItem of Object.values(document.paths || {})) {
    for (const method of ["get", "post", "put", "patch", "delete", "head", "options"]) {
      const operation = pathItem[method];
      if (!operation) continue;

      for (const media of Object.values(operation.requestBody?.content || {})) {
        hydrateSchemaFromExample(media);
      }

      for (const [status, response] of Object.entries(operation.responses || {})) {
        if (!response.description) {
          response.description = /^2/.test(status) ? "请求成功" : "请求失败";
        }
        for (const media of Object.values(response.content || {})) {
          hydrateSchemaFromExample(media);
        }
      }
    }
  }
}

function ensureComponents(document) {
  document.components ||= {};
  document.components.schemas ||= {};

  Object.assign(document.components.schemas, {
    GeminiGenerateContentResponse: {
      type: "object",
      description: "Gemini generateContent 成功响应。图像数据位于 candidates[].content.parts[].inlineData.data。",
      properties: {
        candidates: {
          type: "array",
          items: {
            type: "object",
            properties: {
              content: {
                type: "object",
                properties: {
                  role: { type: "string" },
                  parts: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        text: { type: "string", description: "模型返回的文本。" },
                        inlineData: {
                          type: "object",
                          description: "模型返回的内联图像或其他二进制数据。",
                          properties: {
                            mimeType: { type: "string", example: "image/png" },
                            data: { type: "string", format: "byte", description: "Base64 编码的数据。" },
                          },
                        },
                      },
                    },
                  },
                },
              },
              finishReason: { type: "string" },
            },
          },
        },
        promptFeedback: { type: "object", additionalProperties: true },
        usageMetadata: {
          type: "object",
          properties: {
            promptTokenCount: { type: "integer" },
            candidatesTokenCount: { type: "integer" },
            totalTokenCount: { type: "integer" },
          },
        },
      },
    },
    LumaGeneration: {
      type: "object",
      properties: {
        id: { type: "string", description: "任务 ID。" },
        prompt: { type: "string", description: "用于生成视频的提示词。" },
        state: { type: "string", description: "任务状态，例如 pending、processing 或 completed。" },
        created_at: { type: "string", format: "date-time" },
        video: {
          nullable: true,
          description: "任务完成后返回的视频信息。",
          oneOf: [
            { type: "string", format: "uri" },
            { type: "object", additionalProperties: true },
          ],
        },
        liked: { type: "boolean", nullable: true },
        estimate_wait_seconds: { type: "number", nullable: true },
      },
    },
    FishTTSRequest: {
      type: "object",
      required: ["text"],
      properties: {
        text: { type: "string", description: "要合成的文本。" },
        reference_id: { type: "string", description: "预先创建的音色或模型 ID。" },
        references: {
          type: "array",
          description: "直接随请求提供的参考音频和对应文本。",
          items: {
            type: "object",
            required: ["audio", "text"],
            properties: {
              audio: { type: "string", format: "byte", description: "Base64 编码的参考音频。" },
              text: { type: "string", description: "参考音频对应的文本。" },
            },
          },
        },
        temperature: { type: "number", default: 0.7, minimum: 0, maximum: 1 },
        top_p: { type: "number", default: 0.7, minimum: 0, maximum: 1 },
        chunk_length: { type: "integer", default: 300, minimum: 100, maximum: 300 },
        normalize: { type: "boolean", default: true },
        format: { type: "string", enum: ["wav", "pcm", "mp3", "opus"], default: "mp3" },
        sample_rate: { type: "integer", nullable: true, description: "输出音频的采样率；不传时使用对应格式的默认值。" },
        mp3_bitrate: { type: "integer", enum: [64, 128, 192], default: 128 },
        opus_bitrate: { type: "integer", enum: [-1000, 24000, 32000, 48000, 64000], default: -1000 },
        latency: { type: "string", enum: ["low", "normal", "balanced"], default: "normal", description: "延迟与质量的平衡模式。" },
        max_new_tokens: { type: "integer", default: 1024 },
        repetition_penalty: { type: "number", default: 1.2 },
        min_chunk_length: { type: "integer", default: 50, minimum: 0, maximum: 100 },
        condition_on_previous_chunks: { type: "boolean", default: true },
        early_stop_threshold: { type: "number", default: 1, minimum: 0, maximum: 1 },
        prosody: {
          type: "object",
          properties: {
            speed: { type: "number", description: "语速倍率。" },
            volume: { type: "number", description: "音量调整值。" },
            normalize_loudness: { type: "boolean", description: "是否归一化输出响度。" },
          },
        },
      },
    },
    FishASRResponse: {
      type: "object",
      required: ["text", "duration", "segments"],
      properties: {
        text: { type: "string", description: "完整识别文本。" },
        duration: { type: "number", description: "音频时长，单位为秒。" },
        segments: {
          type: "array",
          items: {
            type: "object",
            required: ["text", "start", "end"],
            properties: {
              text: { type: "string" },
              start: { type: "number", description: "片段开始时间，单位为秒。" },
              end: { type: "number", description: "片段结束时间，单位为秒。" },
            },
          },
        },
      },
    },
    RunwayTaskCreated: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", format: "uuid", description: "用于查询任务状态的 Runway 任务 ID。" },
      },
    },
    MewXAIImageTaskCreated: {
      type: "object",
      required: ["code", "msg", "data"],
      properties: {
        code: { type: "integer", example: 0 },
        msg: { type: "string", example: "成功" },
        data: {
          type: "object",
          required: ["img_uuid"],
          properties: {
            img_uuid: { type: "string", format: "uuid", description: "用于查询图片生成结果的任务 ID。" },
          },
        },
      },
    },
    LegacyPptResponse: {
      type: "object",
      description: "历史 PPT 接口的通用响应外层。原始规范未给出 data 的固定结构。",
      properties: {
        code: { type: "integer", description: "业务状态码。" },
        message: { type: "string", description: "状态说明。" },
        data: { type: "object", nullable: true, additionalProperties: true },
      },
    },
  });
}

function operation(document, route, method) {
  return document.paths?.[route]?.[method];
}

function setJsonResponse(document, route, method, schema, description) {
  const target = operation(document, route, method);
  if (!target) return;
  const status = Object.keys(target.responses || {}).find((code) => /^2/.test(code)) || "200";
  target.responses ||= {};
  const current = target.responses[status] || {};
  const currentMedia = current.content?.["application/json"] || {};
  target.responses[status] = {
    ...current,
    description,
    content: {
      "application/json": {
        ...currentMedia,
        schema,
      },
    },
  };
}

function setBinaryResponse(document, route, method, mimeType, description) {
  const target = operation(document, route, method);
  if (!target) return;
  const status = Object.keys(target.responses || {}).find((code) => /^2/.test(code)) || "200";
  target.responses ||= {};
  target.responses[status] = {
    ...(target.responses[status] || {}),
    description,
    content: {
      [mimeType]: {
        schema: { type: "string", format: "binary" },
      },
    },
  };
}

function copyResponse(document, fromRoute, fromMethod, toRoute, toMethod, description) {
  const source = operation(document, fromRoute, fromMethod);
  const target = operation(document, toRoute, toMethod);
  if (!source || !target) return;
  const response = source.responses?.["200"];
  if (!response) return;
  target.responses ||= {};
  target.responses["200"] = clone(response);
  target.responses["200"].description = description;
}

function addKnownSchemas(document) {
  copyResponse(
    document,
    "/v1/images/generations",
    "post",
    "/v1/images/edits",
    "post",
    "图片编辑成功，返回生成时间和图片地址。",
  );

  setJsonResponse(
    document,
    "/v1beta/models/gemini-2.5-flash-image:generateContent",
    "post",
    { $ref: "#/components/schemas/GeminiGenerateContentResponse" },
    "生成成功。文本和图片位于 candidates[].content.parts。",
  );

  setBinaryResponse(
    document,
    "/v1/videos/{task_id}/content",
    "get",
    "application/octet-stream",
    "返回生成图片的二进制内容。实际图片格式由 Content-Type 响应头确定。",
  );
  setBinaryResponse(
    document,
    "/v1/videos/{id}/content",
    "get",
    "video/mp4",
    "返回 MP4 视频文件。",
  );
  copyResponse(document, "/v1/videos/{video_id}", "get", "/v1/videos/{id}", "get", "返回视频任务详情。");
  copyResponse(
    document,
    "/v1/videos/{video_id}/remix",
    "post",
    "/v1/videos/{id}/remix",
    "post",
    "返回新建的 remix 视频任务。",
  );
  const remixSource = operation(document, "/v1/videos/{id}/remix", "post");
  const remixTarget = operation(document, "/v1/videos/{video_id}/remix", "post");
  if (remixSource?.requestBody && remixTarget && !remixTarget.requestBody) {
    remixTarget.requestBody = clone(remixSource.requestBody);
  }

  copyResponse(
    document,
    "/suno/v2/uploads/audio",
    "post",
    "/suno/uploads/audio-url",
    "post",
    "上传成功，返回可用于后续任务的音乐片段 ID 和音频时长。",
  );

  for (const route of ["/luma/v1/generations", "/luma-vip/luma/v1/generations"]) {
    setJsonResponse(
      document,
      route,
      "post",
      { $ref: "#/components/schemas/LumaGeneration" },
      "任务创建成功，返回 Luma 视频生成任务。",
    );
  }
  for (const route of ["/luma/v1/task", "/luma-vip/luma/v1/task"]) {
    setJsonResponse(
      document,
      route,
      "get",
      { $ref: "#/components/schemas/LumaGeneration" },
      "返回 Luma 视频生成任务状态和结果。",
    );
  }

  for (const route of [
    "/sd/v2beta/stable-image/generate/ultra",
    "/sd/v2beta/stable-image/generate/core",
    "/sd/v2beta/stable-image/generate/sd3",
  ]) {
    const target = operation(document, route, "post");
    if (!target) continue;
    target.responses["200"] = {
      ...target.responses["200"],
      description: "图片生成成功。返回格式由请求中的 Accept 头决定。",
      content: {
        "image/png": { schema: { type: "string", format: "binary" } },
        "image/jpeg": { schema: { type: "string", format: "binary" } },
        "image/webp": { schema: { type: "string", format: "binary" } },
        "application/json": {
          schema: {
            type: "object",
            properties: {
              image: { type: "string", format: "byte", description: "Base64 编码的图片。" },
              finish_reason: { type: "string" },
              seed: { type: "integer" },
            },
          },
        },
      },
    };
  }

  const fishTts = operation(document, "/fish/v1/tts", "post");
  if (fishTts) {
    fishTts.requestBody.content["application/json"].schema = { $ref: "#/components/schemas/FishTTSRequest" };
    fishTts.requestBody.required = true;
    fishTts.responses["200"] = {
      ...fishTts.responses["200"],
      description: "返回合成后的音频流。音频格式由请求体中的 format 决定。",
      content: {
        "audio/mpeg": { schema: { type: "string", format: "binary" } },
        "audio/wav": { schema: { type: "string", format: "binary" } },
        "audio/ogg": { schema: { type: "string", format: "binary" } },
        "application/octet-stream": { schema: { type: "string", format: "binary" } },
      },
    };
  }

  const fishAsr = operation(document, "/fish/v1/asr", "post");
  if (fishAsr) {
    const schema = fishAsr.requestBody?.content?.["multipart/form-data"]?.schema;
    if (schema) {
      schema.properties.language = { type: "string", description: "音频语言代码；不传时自动检测。" };
      schema.properties.ignore_timestamps = { type: "boolean", default: true, description: "是否忽略精确时间戳；关闭后会增加短音频的处理延迟。" };
    }
    setJsonResponse(
      document,
      "/fish/v1/asr",
      "post",
      { $ref: "#/components/schemas/FishASRResponse" },
      "识别成功，返回完整文本、音频时长和分段时间戳。",
    );
  }

  for (const route of [
    "/runwayml/v1/image_to_video",
    "/runwayml/v1/video_to_video",
    "/runwayml/v1/character_performance",
  ]) {
    setJsonResponse(
      document,
      route,
      "post",
      { $ref: "#/components/schemas/RunwayTaskCreated" },
      "任务创建成功，返回可用于查询状态的任务 ID。",
    );
  }

  for (const route of [
    "/api/v1/images/neuralstyle/generate",
    "/api/v1/images/shadow/generate",
    "/api/v1/images/cute/generate",
  ]) {
    setJsonResponse(
      document,
      route,
      "post",
      { $ref: "#/components/schemas/MewXAIImageTaskCreated" },
      "任务提交成功，返回用于查询结果的 img_uuid。",
    );
  }

  const callback = operation(document, "/api/xxx/xxx", "post");
  if (callback) {
    callback.requestBody = {
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["img_uuid", "user_id", "urls", "duration", "status"],
            properties: {
              img_uuid: { type: "string", format: "uuid" },
              user_id: { type: "string" },
              urls: { type: "array", items: { type: "string", format: "uri" } },
              duration: { type: "number", description: "任务耗时，单位为秒。" },
              status: { type: "integer", description: "1 表示成功，0 表示处理中，-1 表示失败。" },
              qr_content: { type: "string", nullable: true, description: "二维码包含的内容。" },
            },
          },
        },
      },
    };
    setJsonResponse(
      document,
      "/api/xxx/xxx",
      "post",
      {
        type: "object",
        required: ["code"],
        properties: { code: { type: "integer", example: 0 } },
      },
      "回调接收成功。必须返回 code: 0。",
    );
  }

  for (const route of ["/api/ppt/directGeneratePptx", "/api/pptjson/json2ppt"]) {
    setJsonResponse(
      document,
      route,
      "post",
      { $ref: "#/components/schemas/LegacyPptResponse" },
      "历史接口调用成功。原始规范未提供 data 的固定字段。",
    );
  }
  setBinaryResponse(
    document,
    "/ppt/updateOutline",
    "post",
    "text/event-stream",
    "以 Server-Sent Events 流式返回修改后的大纲，事件结构与 generateOutline 相同。",
  );

  const cancel = operation(document, "/ent/v2/tasks/{id}/cancel", "post");
  if (cancel?.responses?.["200"]) {
    cancel.responses["200"].description = "取消成功。此接口不返回响应体。";
    delete cancel.responses["200"].content;
    cancel["x-maxapi-no-response-body"] = true;
  }

  for (const [route, method] of [
    ["/v1/tasks/id", "get"],
    ["/api/ppt/xxx", "get"],
    ["/api/v1/images/generate", "post"],
    ["/api/v1/mx/validate/checkPayload", "post"],
    ["/api/v1/mx/images/generate", "post"],
  ]) {
    const target = operation(document, route, method);
    if (!target) continue;
    target["x-hidden"] = true;
    target.deprecated = true;
    target.description = [
      target.description,
      "此条目来自上游规范中的占位或残缺定义，缺少可调用所需的完整路径或字段，因此不在文档导航中展示。",
    ].filter(Boolean).join("\n\n");
  }

  for (const [route, method] of [
    ["/mj/task/{id}/cancel", "post"],
    ["/api/v1/mx/images/computed", "post"],
  ]) {
    const target = operation(document, route, method);
    if (target) target["x-maxapi-no-request-body"] = true;
  }
}

function enrichOpenApi(document) {
  hydrateExamples(document);
  ensureComponents(document);
  addKnownSchemas(document);
  return document;
}

module.exports = {
  enrichOpenApi,
  exampleFromMedia,
  inferSchema,
  schemaHasDetails,
};
