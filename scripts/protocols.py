"""Public gateway protocols. Model IDs are examples, independent of today's inventory."""


def extend(spec, path, t):
    lang = path.name
    security = spec["components"]["securitySchemes"]
    security["AnthropicKey"] = {"type": "apiKey", "in": "header", "name": "x-api-key", "description": t("MaxAPI 模型密钥。", "MaxAPI model key.")}
    security["GoogleKey"] = {"type": "apiKey", "in": "header", "name": "x-goog-api-key", "description": t("MaxAPI 模型密钥。", "MaxAPI model key.")}
    text = {"type": "string"}
    integer = {"type": "integer"}
    flag = {"type": "boolean"}
    number = {"type": "number"}
    file = dict(type="string", format="binary")

    def obj(**props):
        return dict(type="object", properties=props)

    def array(schema):
        return dict(type="array", items=schema)

    def field(schema, zh, en):
        return dict(schema, description=t(zh, en))

    def param(name, schema, where="header"):
        return {"name": name, "in": where, "required": True, "schema": schema}

    def add(slug, route, title, detail, output, sample=None, fields=None, required="", example=None,
            auth="Bearer", params=(), encoding="application/json", response_type="application/json", stream=False):
        method = "post" if fields else "get"
        content = {response_type: {"schema": output}}
        if example:
            content[response_type]["example"] = example
        if stream:
            content["text/event-stream"] = {"schema": text}
        description = detail
        if method == "post":
            description += t(" 需先开通兼容模型，请确认示例模型 ID 对当前密钥可用。", " Requires a compatible model. Replace the sample model ID with one available to your key.")
        operation = dict(operationId=slug, summary=title, description=description,
                         security=[{auth: []}] if auth else [],
                         responses={"200": {"description": t("成功响应", "Successful response"), "content": content},
                                    "default": {"description": t("检查 HTTP 状态、错误和请求 ID。", "Check HTTP status, error and request ID.")}})
        if fields:
            body = {"schema": dict(obj(**fields), required=required.split())}
            if sample:
                body["example"] = sample
            operation["requestBody"] = {"required": True, "content": {encoding: body}}
        if params:
            operation["parameters"] = list(params)
        spec["paths"][route] = {method: operation}
        page = f'---\ntitle: "{title}"\nopenapi: /{lang}/openapi.json {method.upper()} {route}\n---\n'
        (path / "api" / (slug + ".mdx")).write_text(page)

    model = field(text, "从当前密钥的模型列表复制完整 ID。", "Copy the exact ID from your key's model list.")
    prompt = field(text, "描述目标画面。", "Describe the desired image.")
    stream = field(flag, "设为 true 时返回 SSE 事件流。", "Set to true for an SSE event stream.")
    tools = field(array({"type": "object"}), "由客户端定义的工具，按模型能力填写。", "Client-defined tools, when supported.")
    messages = array(dict(obj(role=text, content={"oneOf": [text, array({"type": "object"})]},
                              tool_call_id=text, tool_calls=array({"type": "object"})), required=["role"]))
    usage = obj(prompt_tokens=integer, completion_tokens=integer, total_tokens=integer,
                prompt_tokens_details=obj(cached_tokens=integer))
    io = obj(input_tokens=integer, output_tokens=integer)
    question = "Reply with the word ready."
    turn = dict(role="user", content=question)
    answer = dict(role="assistant", content="ready")
    temp = field(number, "采样温度，部分模型只接受默认设置。", "Sampling temperature. Some models only accept defaults.")
    add("chat", "/v1/chat/completions", t("对话补全", "Chat Completions"),
        t("提交有序消息，读取 choices[].message。流式请求读取 choices[].delta。", "Send ordered messages. Read choices[].message or choices[].delta for streaming."),
        obj(id=text, model=text, choices=array(obj(index=integer, message=obj(role=text, content=text, tool_calls=tools), finish_reason=text)), usage=usage),
        dict(model="gpt-4o", messages=[turn]),
        dict(model=model, messages=messages, stream=stream, stream_options=obj(include_usage=flag), temperature=temp,
             max_completion_tokens=integer, max_tokens=integer, tools=tools, tool_choice={"oneOf": [text, {"type": "object"}]},
             response_format=obj(type=text, json_schema={"type": "object"})), "model messages",
        dict(choices=[dict(index=0, message=answer, finish_reason="stop")]), stream=True)
    add("responses", "/v1/responses", t("创建响应", "Create a response"),
        t("传入文本或输入项，按类型解析 output 中的消息和工具调用。", "Pass text or input items. Inspect output by item type for messages and tool calls."),
        obj(id=text, status=text, output=array(obj(type=text, role=text, content=array(obj(type=text, text=text)), call_id=text, name=text, arguments=text)), usage=io),
        dict(model="YOUR_RESPONSES_MODEL", input=question),
        dict(model=model, input={"oneOf": [text, array({"type": "object"})]}, instructions=text, stream=stream,
             tools=tools, max_output_tokens=integer, temperature=temp, text=obj(format={"type": "object"})), "model input",
        dict(status="completed", output=[dict(type="message", role="assistant", content=[dict(type="output_text", text="ready")])]), stream=True)
    add("messages", "/v1/messages", t("Claude 消息", "Claude Messages"),
        t("使用独立的 system 字段。按类型解析 content 数组。", "Use a separate system field. Parse the content array by block type."),
        obj(id=text, role=text, content=array(obj(type=text, text=text, name=text, input={"type": "object"})), stop_reason=text,
            usage=dict(io, properties={**io["properties"], "cache_read_input_tokens": integer, "cache_creation_input_tokens": integer})),
        dict(model="YOUR_CLAUDE_MODEL", messages=[turn], max_tokens=128),
        dict(model=model, messages=array(obj(role=text, content={"oneOf": [text, array({"type": "object"})]})),
             system={"oneOf": [text, array({"type": "object"})]}, max_tokens=dict(integer, minimum=1), stream=stream, temperature=temp, tools=tools),
        "model max_tokens messages", dict(role="assistant", content=[dict(type="text", text="ready")], stop_reason="end_turn"),
        auth="AnthropicKey", params=[param("anthropic-version", dict(text, example="2023-06-01"))], stream=True)
    parts = array(obj(text=text, inlineData=obj(mimeType=text, data=text), functionCall={"type": "object"}))
    gemini = obj(role=text, parts=parts)
    for streaming in (False, True):
        action = "streamGenerateContent" if streaming else "generateContent"
        params = [param("model", dict(model, example="YOUR_GEMINI_MODEL"), "path")]
        if streaming:
            params.append(param("alt", dict(text, enum=["sse"], example="sse"), "query"))
        add("gemini-stream" if streaming else "gemini", "/v1beta/models/{model}:" + action,
            t("Gemini 流式生成", "Stream Gemini content") if streaming else t("Gemini 内容生成", "Generate Gemini content"),
            t("设置 alt=sse 并按事件读取文本增量。", "Set alt=sse and process text from each event.") if streaming else
            t("模型名写在 URL 中。读取 candidates[].content.parts。", "Put the model in the URL. Read candidates[].content.parts."),
            text if streaming else obj(candidates=array(obj(content=gemini, finishReason=text)), usageMetadata=obj(promptTokenCount=integer, candidatesTokenCount=integer, totalTokenCount=integer)),
            dict(contents=[dict(role="user", parts=[dict(text=question)])]),
            dict(contents=array(gemini), systemInstruction=obj(parts=parts), generationConfig=obj(temperature=temp, maxOutputTokens=integer), tools=tools),
            "contents", None if streaming else dict(candidates=[dict(content=dict(role="model", parts=[dict(text="ready")]))]),
            auth="GoogleKey", params=params, response_type="text/event-stream" if streaming else "application/json")
    add("embeddings", "/v1/embeddings", t("文本向量", "Create embeddings"),
        t("通过 index 将返回向量和原输入对齐。", "Match each vector to its input by index."),
        obj(data=array(obj(index=integer, embedding=array(number))), usage=obj(prompt_tokens=integer, total_tokens=integer)),
        dict(model="YOUR_EMBEDDING_MODEL", input=["A paper boat", "A mountain lake"]),
        dict(model=model, input={"oneOf": [text, array(text)]}, dimensions=integer), "model input")
    add("rerank", "/v1/rerank", t("文档重排", "Rerank documents"),
        t("根据查询给候选文本打分。结果 index 对应原列表位置。", "Score candidate documents for the query. The index refers to the original list."),
        obj(results=array(obj(index=integer, relevance_score=number, document={"type": "object"}))),
        dict(model="YOUR_RERANK_MODEL", query="Where do I view invoices?", documents=["Keys", "Billing history"], top_n=1),
        dict(model=model, query=text, documents=array(text), top_n=integer, return_documents=flag), "model query documents",
        dict(results=[dict(index=1, relevance_score=0.95)]))
    picture = obj(data=array(obj(url=text, b64_json=text, revised_prompt=text)))
    add("image-create", "/v1/images/generations", t("生成图片", "Generate an image"),
        t("仅用于兼容图像接口的模型。Midjourney 使用专属任务接口。", "For compatible image models. Use the dedicated task endpoints for Midjourney."),
        picture, dict(model="YOUR_IMAGE_MODEL", prompt="A paper boat at sunrise"),
        dict(model=model, prompt=prompt, size=text, quality=text, n=integer), "model prompt")
    add("image-edit", "/v1/images/edits", t("编辑上传的图片", "Edit an uploaded image"),
        t("使用 multipart 表单上传原图。遮罩取决于模型支持。", "Upload the source as multipart form data. Mask support varies."),
        picture, fields=dict(model=model, image=file, prompt=prompt, mask=file, size=text),
        required="model image prompt", encoding="multipart/form-data")
    for item, title in [("transcriptions", t("语音转文字", "Transcribe audio")), ("translations", t("音频翻译", "Translate audio"))]:
        add(item, "/v1/audio/" + item, title, t("上传音频文件，默认 JSON 响应中读取 text。", "Upload an audio file and read text in the default JSON response."),
            obj(text=text), fields=dict(model=model, file=file, prompt=text, response_format=text), required="file model", encoding="multipart/form-data")
    add("speech", "/v1/audio/speech", t("文字转语音", "Generate speech"), t("成功后将二进制响应写入音频文件。", "Save the successful binary response to an audio file."),
        file, dict(model="YOUR_SPEECH_MODEL", voice="YOUR_VOICE", input="Ready.", response_format="mp3"),
        dict(model=model, input=text, voice=text, response_format=text, speed=number), "model input voice", response_type="audio/mpeg")
    add("quota", "/api/usage/token/", t("查询密钥额度", "Read key usage"),
        t("保留路径末尾的斜线。数值为内部额度单位。", "Keep the trailing slash. Values use internal quota units."),
        obj(code=flag, message=text, data=obj(name=text, total_granted=integer, total_used=integer, total_available=integer,
            unlimited_quota=flag, expires_at=integer, model_limits_enabled=flag, model_limits={"type": "object"},
            user_quota=obj(total_available=integer, total_used=integer))))
    add("pricing", "/api/pricing", t("公开模型与价格", "Public model pricing"),
        t("按 model_name 查找模型，结合计费模式和供应商读取价格。", "Look up model_name, then check the billing mode and provider."),
        obj(success=flag, data=array(obj(model_name=text, enable_groups=array(text), supported_endpoint_types=array(text),
            billing_mode=text, task_offers={"type": "object"}, model_price=number, model_ratio=number)),
            supported_endpoint={"type": "object"}, group_ratio={"type": "object"}), auth=None)

