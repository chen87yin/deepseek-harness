/** Model-facing enterprise image and video generation over the retained platform catalog. */
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-agent'
import type {
  AttachmentId, FileAttachmentRef, ImageAttachmentRef, SaveFileAttachment, SaveImageAttachment,
} from '@deepseek-ai/dsh-attachment'
import type { EnterpriseModelGateway } from '@deepseek-ai/dsh-enterprise-model-gateway'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-enterprise-media'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { defineTool, ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'

/** Plugin name used by the Desktop enterprise profile. */
export const name = 'tool-enterprise-media'
/** Services required by the model-facing generation tools. */
export const inject = ['attachments', 'enterpriseModelGateway', 'tools']

const MAX_PROMPT_CHARACTERS = 8_000
const MAX_MODEL_CHARACTERS = 200
const MAX_SIZE_CHARACTERS = 64
const IMAGE_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
const VIDEO_MEDIA_TYPES = ['video/mp4', 'video/webm'] as const

const IMAGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', enum: IMAGE_MEDIA_TYPES, required: true },
    bytes: { type: 'integer', required: true },
    width: { type: 'integer', required: true },
    height: { type: 'integer', required: true },
    name: { type: 'string' },
    revisedPrompt: { type: 'string' },
  },
} as const

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    model: { type: 'string', required: true },
    prompt: { type: 'string', required: true },
    size: { type: 'string' },
    images: { type: 'array', required: true, items: IMAGE_SCHEMA },
  },
} as const

const VIDEO_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    attachmentId: { type: 'string', required: true },
    mediaType: { type: 'string', enum: VIDEO_MEDIA_TYPES, required: true },
    bytes: { type: 'integer', required: true },
    name: { type: 'string', required: true },
  },
} as const

const VIDEO_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    model: { type: 'string', required: true },
    prompt: { type: 'string', required: true },
    size: { type: 'string' },
    seconds: { type: 'integer' },
    taskId: { type: 'string', required: true },
    videos: { type: 'array', required: true, items: VIDEO_SCHEMA },
  },
} as const

interface ImageToolOutput {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly images: {
    readonly attachmentId: string
    readonly mediaType: (typeof IMAGE_MEDIA_TYPES)[number]
    readonly bytes: number
    readonly width: number
    readonly height: number
    readonly name?: string
    readonly revisedPrompt?: string
  }[]
}

interface VideoToolOutput {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly seconds?: number
  readonly taskId: string
  readonly videos: {
    readonly attachmentId: string
    readonly mediaType: (typeof VIDEO_MEDIA_TYPES)[number]
    readonly bytes: number
    readonly name: string
  }[]
}

function attachmentRef(image: ImageToolOutput['images'][number]): ImageAttachmentRef {
  return {
    attachmentId: brandString<AttachmentId>(image.attachmentId),
    mediaType: image.mediaType,
    bytes: image.bytes,
    width: image.width,
    height: image.height,
    ...image.name === undefined ? {} : { name: image.name },
  }
}

function renderImages(value: ImageToolOutput, action: 'Generated' | 'Edited'): ContentBlock[] {
  const count = value.images.length
  return [
    {
      type: 'text',
      text: `${action} ${String(count)} image${count === 1 ? '' : 's'} with ${value.model}`
        + `${value.size === undefined ? '' : ` at ${value.size}`}.`,
    },
    ...value.images.flatMap((image): ContentBlock[] => [
      ...image.revisedPrompt === undefined ? [] : [{ type: 'text' as const, text: `Revised prompt: ${image.revisedPrompt}` }],
      { type: 'image', attachment: attachmentRef(image) },
    ]),
  ]
}

function imageName(prefix: 'generated' | 'edited', index: number, mediaType: ImageAttachmentRef['mediaType']): string {
  let extension: 'gif' | 'jpg' | 'png' | 'webp'
  switch (mediaType) {
    case 'image/jpeg': extension = 'jpg'; break
    case 'image/webp': extension = 'webp'; break
    case 'image/gif': extension = 'gif'; break
    default: extension = 'png'
  }
  return `${prefix}-image-${String(index + 1)}.${extension}`
}

function fileRef(video: VideoToolOutput['videos'][number]): FileAttachmentRef {
  return {
    attachmentId: brandString<AttachmentId>(video.attachmentId),
    name: video.name,
    bytes: video.bytes,
  }
}

function renderVideos(value: VideoToolOutput): ContentBlock[] {
  return [
    {
      type: 'text',
      text: `Generated 1 video with ${value.model}`
        + (value.size === undefined ? '' : ` at ${value.size}`)
        + (value.seconds === undefined ? '' : ` for ${String(value.seconds)} seconds`) + '.',
    },
    ...value.videos.map((video): ContentBlock => ({ type: 'file', attachment: fileRef(video) })),
  ]
}

function videoName(index: number, mediaType: VideoAttachmentRef['mediaType']): string {
  return `generated-video-${String(index + 1)}.${mediaType === 'video/webm' ? 'webm' : 'mp4'}`
}

function validateCommonGenerationArgs(prompt: string, model: string | undefined, size: string | undefined): string[] {
  const violations: string[] = []
  if (prompt === '') violations.push('prompt must not be empty')
  if (Array.from(prompt).length > MAX_PROMPT_CHARACTERS) {
    violations.push(`prompt exceeds ${String(MAX_PROMPT_CHARACTERS)} characters`)
  }
  if (model !== undefined && (model === '' || model.length > MAX_MODEL_CHARACTERS)) {
    violations.push(`model must contain 1 through ${String(MAX_MODEL_CHARACTERS)} characters`)
  }
  if (size !== undefined && (size === '' || size.length > MAX_SIZE_CHARACTERS || /[\u0000-\u001f\u007f]/u.test(size))) {
    violations.push(`size must contain 1 through ${String(MAX_SIZE_CHARACTERS)} printable characters`)
  }
  return violations
}

/**
 * Register enterprise image generation as a model-facing tool.
 * @param ctx - plugin context that owns the tool registration.
 */
export function apply(ctx: Context): void {
  const gateway = ctx.enterpriseModelGateway
  ctx.tools.register(defineTool({
    name: 'generate_image',
    description: 'Generate an image from text, or edit an image already visible in the current conversation. Set sourcePosition to edit; omit it to generate.',
    parameters: {
      prompt: {
        type: 'string',
        required: true,
        description: 'Detailed image description, including intended content, composition, style, lighting, and text to render.',
      },
      model: {
        type: 'string',
        description: 'Optional image-generation model ID from the enterprise platform catalog.',
      },
      sourcePosition: {
        type: 'integer',
        description: 'Optional one-based image position in the current conversation, counting backward from the most recent image. Set this to edit an existing image.',
      },
      size: {
        type: 'string',
        description: 'Optional provider-specific output size such as 1024x1024; omit to use the model default.',
      },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (args, value) => renderImages(value, args.sourcePosition === undefined ? 'Generated' : 'Edited'),
      presentationMeta: (_args, value) => ({
        model: value.model,
        prompt: value.prompt,
        ...(value.size === undefined ? {} : { size: value.size }),
      }),
    },
    timeoutMs: 600_000,
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<ImageToolOutput> {
      const prompt = args.prompt.trim()
      const model = args.model?.trim()
      const size = args.size?.trim()
      const sourcePosition = args.sourcePosition
      const violations = validateCommonGenerationArgs(prompt, model, size)
      if (sourcePosition !== undefined && (!Number.isSafeInteger(sourcePosition) || sourcePosition < 1)) {
        violations.push('sourcePosition must be a positive integer')
      }
      if (violations.length > 0) throw new ToolArgsError(violations)
      exec.signal.throwIfAborted()
      let generated: Awaited<ReturnType<EnterpriseModelGateway['generateImage']>>
      let imagePrefix: 'generated' | 'edited' = 'generated'
      if (sourcePosition === undefined) {
        generated = await gateway.generateImage({
          prompt,
          ...(model === undefined ? {} : { model }),
          ...(size === undefined ? {} : { size }),
          signal: exec.signal,
        })
      } else {
        if (exec.agent === undefined) throw new ToolContextUnavailableError('generate_image image editing requires a live Agent and Session')
        const sources = exec.agent.session.deriveMessages()
          .flatMap(message => message.content)
          .flatMap(block => block.type === 'image' ? [block.attachment] : [])
          .reverse()
        const source = sources[sourcePosition - 1]
        if (source === undefined) {
          throw new ToolArgsError([sources.length === 0
            ? 'image editing requires an image in the current conversation'
            : `sourcePosition must be between 1 and ${String(sources.length)}`])
        }
        const stored = await ctx.attachments.readImage(source, exec.signal)
        generated = await gateway.editImage({
          prompt,
          images: [{
            data: stored.data,
            mediaType: stored.ref.mediaType,
            ...stored.ref.name === undefined ? {} : { name: stored.ref.name },
          }],
          ...(model === undefined ? {} : { model }),
          ...(size === undefined ? {} : { size }),
          signal: exec.signal,
        })
        imagePrefix = 'edited'
      }
      const refs = await ctx.attachments.saveImages(generated.images.map((image, index): SaveImageAttachment => ({
        data: image.data,
        mediaType: image.mediaType,
        name: imageName(imagePrefix, index, image.mediaType),
      })))
      return {
        model: generated.model,
        prompt,
        ...(size === undefined ? {} : { size }),
        images: refs.map((ref, index) => {
          const revisedPrompt = generated.images[index]?.revisedPrompt
          return {
            attachmentId: ref.attachmentId,
            mediaType: ref.mediaType,
            bytes: ref.bytes,
            width: ref.width,
            height: ref.height,
            name: ref.name ?? imageName(imagePrefix, index, ref.mediaType),
            ...revisedPrompt === undefined ? {} : { revisedPrompt },
          }
        }),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'generate_video',
    description: 'Create a video or animation from a text request. Use this tool for any request to generate, create, or animate a video or moving scene, including when the user names a video model or duration; do not answer that video generation is unavailable while this tool is available. Omit model unless the user names one.',
    parameters: {
      prompt: {
        type: 'string',
        required: true,
        description: 'Detailed video description. Preserve requested subjects, motion, camera, visual style, aspect ratio, and audio; add only details needed to make the scene coherent.',
      },
      model: {
        type: 'string',
        description: 'Exact video-generation model ID named by the user, such as wan3.0-video. Omit to use the first video-generation model in the platform catalog.',
      },
      size: {
        type: 'string',
        description: 'Provider-specific size or resolution such as 1280*720. Set when the user requests an aspect ratio or resolution; otherwise omit.',
      },
      seconds: {
        type: 'integer',
        description: 'Duration from 2 through 30 seconds. Set the duration requested by the user; use -1 only when the user requests automatic duration.',
      },
    },
    output: {
      schema: VIDEO_OUTPUT_SCHEMA,
      render: (_args, value) => renderVideos(value),
      presentationMeta: (_args, value) => ({
        model: value.model,
        prompt: value.prompt,
        taskId: value.taskId,
        videos: value.videos.map(video => ({
          attachmentId: video.attachmentId,
          mediaType: video.mediaType,
          bytes: video.bytes,
          name: video.name,
        })),
        ...(value.size === undefined ? {} : { size: value.size }),
        ...(value.seconds === undefined ? {} : { seconds: value.seconds }),
      }),
    },
    timeoutMs: 30 * 60_000,
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<VideoToolOutput> {
      const prompt = args.prompt.trim()
      const model = args.model?.trim()
      const size = args.size?.trim()
      const seconds = args.seconds
      const violations = validateCommonGenerationArgs(prompt, model, size)
      if (seconds !== undefined && seconds !== -1 && (seconds < 2 || seconds > 30)) {
        violations.push('seconds must be -1 or an integer from 2 through 30')
      }
      if (violations.length > 0) throw new ToolArgsError(violations)
      exec.signal.throwIfAborted()
      const generated = await gateway.generateVideo({
        prompt,
        ...(model === undefined ? {} : { model }),
        ...(size === undefined ? {} : { size }),
        ...(seconds === undefined ? {} : { seconds }),
        signal: exec.signal,
      })
      const name = videoName(0, generated.video.mediaType)
      const ref = await ctx.attachments.saveFile({
        data: generated.video.data,
        name,
      } satisfies SaveFileAttachment)
      return {
        model: generated.model,
        prompt,
        taskId: generated.video.taskId,
        ...(size === undefined ? {} : { size }),
        ...(seconds === undefined ? {} : { seconds }),
        videos: [{
          attachmentId: ref.attachmentId,
          mediaType: generated.video.mediaType,
          bytes: ref.bytes,
          name: ref.name,
        }],
      }
    },
  }))
}
