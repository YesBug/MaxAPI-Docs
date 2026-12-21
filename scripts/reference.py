"""Build both OpenAPI contracts and their Mintlify pages. Python 3.9+."""
import json
from protocols import extend
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ACTIONS = ["upscale", "variation", "reroll", "pan", "zoom", "inpaint", "video-extend"]
TASKS = ["imagine", "upload", "blend", "describe", "shorten", "edit", "video"] + ACTIONS
MODELS = ["midjourney-" + ("zoom-out" if k == "zoom" else k) for k in TASKS]
MJ = "/midjourney/"
SAMPLE = "A blue paper boat on a still alpine lake, sunrise, cut paper --ar 3:2"
IMAGE = "https://example.com/boat.png"


def build(lang):
    def t(zh, en):
        return zh if lang == "cn" else en

    def obj(props, required=(), strict=False):
        schema = dict(type="object", properties=props)
        if required:
            schema["required"] = list(required)
        if strict:
            schema["additionalProperties"] = False
        return schema

    def field(zh, en, kind="string", **kw):
        return dict(type=kind, description=t(zh, en), **kw)

    def strings(zh, en, **kw):
        return field(zh, en, "array", items={"type": "string"}, **kw)

    def ref(key):
        return {"$ref": "#/components/schemas/" + key}

    path = ROOT / lang
    (path / "api").mkdir(parents=True, exist_ok=True)
    paths, schemas = {}, {}
    spec = dict(openapi="3.0.3", info=dict(title=t("MaxAPI 开发者接口", "MaxAPI developer API"), version="0.7.0"),
                servers=[dict(url="https://api.maxapi.ai")], security=[{"Bearer": []}], paths=paths,
                components=dict(securitySchemes={"Bearer": dict(type="http", scheme="bearer",
                    description=t("使用 MaxAPI 密钥，格式为 Authorization: Bearer YOUR_MAXAPI_KEY。", "Send your MaxAPI key as Authorization: Bearer YOUR_MAXAPI_KEY."))}, schemas=schemas))
    task_id = field("父任务成功后返回的公开 ID。", "Public ID of a successful parent task.", example="TASK_ID")
    index = field("从 1 开始，须对应实际结果。", "One-based position in the actual result.", "integer", minimum=1, maximum=24, example=1)
    image = field("可访问的图片 URL 或含前缀的 Base64 图片。请替换示例地址。", "Accessible image URL or Base64 data URI. Replace the sample URL.", example=IMAGE)
    prompt = field("提示词，最多 6000 个字符。", "Prompt, up to 6,000 characters.", minLength=1, maxLength=6000, example=SAMPLE)
    speed = field("绘图速度。视频不接受 relax。", "Processing speed. Video excludes relax.", enum=["fast", "relax", "turbo"], example="fast")
    bot = field("选择绘图机器人。", "Select the image bot.", enum=["mj", "niji"], example="mj")
    callback = field("仅在启用回调时填写可公开访问的 HTTPS 地址。", "Public HTTPS endpoint, only when callbacks are enabled.", format="uri", maxLength=2048)
    images = strings("图片 URL 或 data URI 数组。", "Array of image URLs or data URIs.", maxItems=5, example=[IMAGE, "https://example.com/lake.png"])
    video = dict(motion=field("运动幅度。", "Motion intensity.", enum=["low", "high"], default="low"),
                 batch_size=field("生成片段数。", "Number of clips.", "integer", enum=[1, 2, 4], example=1),
                 resolution=field("视频分辨率。", "Video resolution.", enum=["480p", "720p"], example="480p"),
                 speed={**speed, "enum": ["fast", "turbo"]}, prompt=prompt)
    inputs = {
        "imagine": (dict(prompt=prompt, images=images, bot_type=bot), ["prompt"]),
        "upload": (dict(images=dict(images, minItems=1)), ["images"]),
        "blend": (dict(images=dict(images, minItems=2), dimensions=field("画幅。", "Canvas orientation.", enum=["SQUARE", "PORTRAIT", "LANDSCAPE"], default="SQUARE"), bot_type=bot), ["images"]),
        "describe": (dict(image=image, bot_type=bot, language=field("描述语言。", "Description language.", enum=["zh", "zh_cn", "en"])), ["image"]),
        "shorten": (dict(prompt=prompt, bot_type=bot), ["prompt"]),
        "edit": (dict(image=image, prompt=prompt), ["image", "prompt"]),
        "video": (dict(image=image, task_id=task_id, index=index, end_image=image,
                       loop=field("循环视频，不能与 end_image 同用。", "Loop the clip. Mutually exclusive with end_image when true.", "boolean"), **video), []),
        "upscale": (dict(index=index, type=field("按可用选项选择风格。", "Choose an available style.", enum=["subtle", "creative"]),
                         scale=field("按可用选项选择倍数。", "Choose an available scale.", "integer", enum=[2, 4])), []),
        "variation": (dict(index=index, strength=field("变化强度。", "Variation strength.", enum=["strong", "subtle"])), []),
        "reroll": (dict(prompt=prompt), []),
        "pan": (dict(index=index, direction=field("扩展方向。", "Pan direction.", enum=["left", "right", "up", "down"]), prompt=prompt), ["direction"]),
        "zoom": (dict(index=index, zoom=field("按父任务可用选项缩小主体。", "Use a supported zoom factor.", "number", minimum=1, maximum=2), prompt=prompt), []),
        "inpaint": (dict(index=index, mask=field("PNG 遮罩的 data URI。", "PNG mask data URI.", pattern="^data:image/png;base64,"), prompt=prompt), ["mask"]),
        "video-extend": (dict(index=dict(index, maximum=4), **video), [])
    }
    unified, direct = [], []
    for op, model in zip(TASKS, MODELS):
        fields, required = inputs[op]
        fields = {"speed": speed, **fields}
        if op in ACTIONS:
            fields = dict(task_id=task_id, **fields)
            required = ["task_id", *required]
        schema = obj(fields, required, True)
        if op == "video":
            schema["oneOf"] = [{"required": ["image"], "not": {"anyOf": [{"required": ["index"]}, {"required": ["task_id"]}]}},
                               {"required": ["task_id"], "not": {"required": ["image"]}}]
        key = op.title().replace("-", "") + "Input"
        schemas[key] = schema
        unified.append(dict(title=model, **obj(dict(model={"type": "string", "enum": [model]}, input=ref(key),
                                                     callback_url=callback), ["model", "input"], True)))
        if op in ACTIONS:
            fields = dict(action={"type": "string", "enum": [op]}, **fields)
            required = ["action", *required]
        post = dict(schema, properties=dict(**fields, notify_hook=callback))
        if required:
            post["required"] = required
        if op in ACTIONS:
            direct.append(dict(title=op, **post))
        else:
            schemas[key.replace("Input", "Request")] = post

    schemas["ActionRequest"] = dict(oneOf=direct, example=dict(action="upscale", task_id="TASK_ID", index=1))
    schemas["SubmitRequest"] = dict(oneOf=unified, example=dict(model=MODELS[0], input=dict(prompt=SAMPLE, speed="fast")))
    schemas["Models"] = obj(dict(object={"type": "string", "example": "list"}, data=dict(type="array", items=obj(dict(
        id=field("调用时使用的模型 ID。", "Model ID for requests.", example=MODELS[0]), object={"type": "string", "example": "model"})))))
    common = dict(created_at=field("创建时间，Unix 秒。", "Creation time in Unix seconds.", "integer", format="int64"),
                  actions=strings("该结果可用的后续操作。", "Follow-up actions for this result."),
                  action_options=dict(type="array", items=obj({k: {"type": v} for k, v in
                    dict(action="string", index="integer", type="string", scale="integer", strength="string", direction="string", zoom="number").items()})),
                  usage=obj(dict(type={"type": "string"}, amount_usd=field("计费金额，美元。", "Charge in USD.", "number"),
                                 units=dict(type="number", nullable=True), settlement_basis={"type": "string"})))
    finished = field("结束时间，Unix 秒。", "Finish time in Unix seconds.", "integer", format="int64")
    error = field("失败原因。", "Failure reason.")
    ident = field("公开任务 ID。", "Public task ID.", example="TASK_ID")
    schemas["DirectResult"] = obj(dict(task_id=ident, status=dict(type="string", enum=["submitted", "in_progress", "success", "failure"]),
        action={"type": "string"}, prompt={"type": "string"}, speed=speed, images=strings("图片地址。", "Image URLs."),
        videos=strings("视频地址。", "Video URLs."), descriptions=strings("描述或精简文本。", "Descriptions or shortened text."),
        finished_at=finished, fail_reason=error, seed={"type": "integer"}, **common), ["task_id", "status"])
    schemas["TaskResult"] = obj(dict(id=ident, status=dict(type="string", enum=["queued", "in_progress", "completed", "failed"]),
        outputs=strings("按顺序返回的链接或文本。", "Ordered media URLs or text."), completed_at=finished, error=error, **common), ["id", "status"])
    schemas["Failure"] = obj(dict(error=obj({k: {"type": "string"} for k in ["code", "message", "reason", "type"]})))


    samples = {
        "imagine": dict(prompt=SAMPLE, speed="fast"),
        "upload": dict(images=[IMAGE]),
        "blend": dict(images=images["example"], dimensions="LANDSCAPE"),
        "describe": dict(image=IMAGE, language=t("zh", "en")),
        "shorten": dict(prompt=SAMPLE),
        "edit": dict(image=IMAGE, prompt="The same boat at blue hour, lanterns on the shore"),
        "video": dict(image=IMAGE, motion="low", batch_size=1, speed="fast", resolution="480p"),
        "action": schemas["ActionRequest"]["example"],
        "submit": schemas["SubmitRequest"]["example"],
    }

    def endpoint(slug, route, title, description, body=None, response="DirectResult"):
        method = "post" if body else "get"
        def content(which):
            return {"application/json": {"schema": ref(which)}}
        success = content(response)
        if response != "Models":
            example = (dict(id="TASK_ID", status="queued") if body else dict(id="TASK_ID", status="completed", outputs=[IMAGE])) if response == "TaskResult" else (
                dict(task_id="TASK_ID", status="submitted", action="upscale" if slug == "action" else slug) if body else
                dict(task_id="TASK_ID", status="success", action="imagine", images=[IMAGE], actions=["upscale", "video"]))
            success["application/json"]["example"] = example
        operation = dict(operationId=slug, summary=title, description=description, responses={
            "200": dict(description=t("读取 status 判断任务是否完成。" if response != "Models" else "可用模型。",
                                      "Check status for completion." if response != "Models" else "Available models."), content=success),
            "default": dict(description=t("检查 HTTP 状态和错误信息。", "Check HTTP status and error details."), content=content("Failure"))})
        if body:
            request = content(body)
            request["application/json"]["example"] = samples[slug]
            operation["requestBody"] = dict(required=True, content=request)
        if "{id}" in route:
            operation["parameters"] = [{"name": "id", "in": "path", "required": True, "schema": ident}]
        paths[route] = {method: operation}
        page = f'---\ntitle: "{title}"\nopenapi: /{lang}/openapi.json {method.upper()} {route}\n---\n'
        (path / "api" / (slug + ".mdx")).write_text(page)

    endpoint("models", "/v1/models", t("列出模型", "List models"), t("检查当前密钥能看到哪些模型。复制 data 中的 id。", "List models visible to your key. Copy the id from data."), response="Models")
    endpoint("submit", "/v1/task/submit", t("提交统一任务", "Submit a task"), t("选择一个模型，在 input 中传参。返回 id，供统一查询使用。", "Select a model and pass its parameters in input. Keep the returned id for polling."), "SubmitRequest", "TaskResult")
    endpoint("task", "/v1/task/{id}", t("查询统一任务", "Retrieve a task"), t("完成时读取 outputs，失败时读取 error。", "Read outputs on completion or error on failure."), response="TaskResult")
    for slug, zh, en, description in [
        ("imagine", "文生图", "Generate images", t("用提示词生成图像。可附加最多 5 张参考图。", "Generate images from text with up to five optional reference images.")),
        ("upload", "上传图片", "Upload images", t("传入 1 至 5 张图，成功后读取 images。", "Send one to five images. Read images on success.")),
        ("blend", "融合图片", "Blend images", t("融合 2 至 5 张图片。不要附加 prompt。", "Combine two to five images. Omit prompt.")),
        ("describe", "图片反推", "Describe an image", t("可能直接返回 descriptions，也可能返回需要继续查询的任务。", "Read descriptions if ready, or poll the returned task.")),
        ("shorten", "精简提示词", "Shorten a prompt", t("提交原提示词，成功后读取 descriptions。", "Submit a prompt and read descriptions on success.")),
        ("edit", "编辑图片", "Edit an image", t("输入原图和目标画面描述。局部重绘请使用后续操作接口。", "Provide a source image and target prompt. Use the action endpoint for inpainting.")),
        ("video", "生成视频", "Generate video", t("传入 image 或使用已完成任务的 task_id 和 index。示例地址须替换。", "Provide an image or a completed task_id and index. Replace the example URL.")),
        ("action", "执行后续操作", "Run an action", t("先查父任务的 actions 和 action_options。按所选操作传参，保存新的 task_id。", "Check actions and action_options on the parent. Supply only the selected fields and save the new task_id."))]:
        endpoint(slug, MJ + slug, t(zh, en), description, slug.title() + "Request")
    endpoint("result", MJ + "task/{id}", t("查询绘图与视频任务", "Retrieve a Midjourney task"), t("成功后按操作读取 images、videos 或 descriptions。", "On success, read images, videos or descriptions for the requested operation."))
    extend(spec, path, t)
    (path / "openapi.json").write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    for language in ("cn", "en"):
        build(language)
