import { Buffer } from 'node:buffer'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AttachmentId, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type {
  EnterpriseModelGateway, GeneratedImage, GeneratedVideo,
} from '@deepseek-ai/dsh-enterprise-model-gateway'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/index.ts'

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

interface ImageValue {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly images: readonly object[]
}

interface VideoValue {
  readonly model: string
  readonly prompt: string
  readonly size?: string
  readonly seconds?: number
  readonly taskId: string
  readonly videos: readonly object[]
}

interface MediaParameter {
  readonly type: 'string' | 'integer'
  readonly description: string
}

interface MediaParameters {
  readonly type: 'object'
  readonly properties: Readonly<Record<string, MediaParameter>>
}

function fixture(
  images: readonly GeneratedImage[],
  refNames: readonly (string | undefined)[] = [],
  generatedVideo?: GeneratedVideo,
) {
  let definition: {
    readonly description: string
    readonly parameters: MediaParameters
    readonly output: {
      render: (args: object, value: ImageValue) => readonly object[]
      presentationMeta: (args: object, value: ImageValue) => object
    }
    readonly isConcurrencySafe: (args: { prompt: string }) => boolean
    readonly execute: (
      args: { prompt: string; sourcePosition?: number; model?: string; size?: string },
      exec: ToolExec,
    ) => Promise<ImageValue>
  } | undefined
  let videoDefinition: {
    readonly description: string
    readonly parameters: MediaParameters
    readonly output: {
      render: (args: object, value: VideoValue) => readonly object[]
      presentationMeta: (args: object, value: VideoValue) => object
    }
    readonly isConcurrencySafe: (args: { prompt: string }) => boolean
    readonly execute: (
      args: { prompt: string; model?: string; size?: string; seconds?: number },
      exec: { signal: AbortSignal },
    ) => Promise<VideoValue>
  } | undefined
  const saveImages = vi.fn(async (inputs: readonly { mediaType: string; data: Uint8Array }[]) => inputs.map((input, index) => ({
    attachmentId: `sha256:${String(index + 1).padStart(64, '0')}`,
    mediaType: input.mediaType,
    bytes: input.data.byteLength,
    width: 1,
    height: 1,
    ...refNames[index] === undefined ? {} : { name: refNames[index] },
  })))
  const generateImage = vi.fn<EnterpriseModelGateway['generateImage']>(async () => ({ model: 'image-model', images }))
  const editImage = vi.fn<EnterpriseModelGateway['editImage']>(async () => ({ model: 'image-model', images }))
  const sourceImage: ImageAttachmentRef = {
    attachmentId: brandString<AttachmentId>(`sha256:${'b'.repeat(64)}`),
    mediaType: 'image/png',
    bytes: PNG.byteLength,
    width: 8,
    height: 8,
    name: 'source.png',
  }
  const readImage = vi.fn(async () => ({ ref: sourceImage, data: PNG }))
  const video: GeneratedVideo = generatedVideo ?? {
    data: Uint8Array.of(1, 2, 3),
    mediaType: 'video/mp4',
    taskId: 'video-task',
  }
  const generateVideo = vi.fn<EnterpriseModelGateway['generateVideo']>(async () => ({ model: 'video-model', video }))
  const saveFile = vi.fn(async (input: { name?: string; data: Uint8Array }) => ({
    attachmentId: brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`),
    name: input.name ?? 'generated-video.mp4',
    bytes: input.data.byteLength,
  }))
  const ctx = new Context()
  Object.assign(ctx, {
    attachments: { readImage, saveImages, saveFile },
    enterpriseModelGateway: { editImage, generateImage, generateVideo },
    tools: {
      register: vi.fn((value: { name?: string }) => {
        if (value.name === 'generate_image') definition = value as typeof definition
        if (value.name === 'generate_video') videoDefinition = value as typeof videoDefinition
        return async () => {}
      }),
    },
  })
  apply(ctx)
  if (definition === undefined || videoDefinition === undefined) {
    throw new Error('enterprise media tools were not registered')
  }
  return {
    definition, videoDefinition, editImage, generateImage, generateVideo, readImage, saveImages, saveFile, sourceImage,
  }
}

interface ToolExec {
  readonly signal: AbortSignal
  readonly agent?: {
    readonly session: {
      deriveMessages(): readonly { readonly content: readonly object[] }[]
    }
  }
}

function editExec(images: readonly ImageAttachmentRef[]): ToolExec {
  return {
    signal: new AbortController().signal,
    agent: {
      session: {
        deriveMessages: () => images.map(attachment => ({
          content: [{ type: 'image', attachment }],
        })),
      },
    },
  }
}

describe('enterprise media tool plugin', () => {
  it('declares the services required by image generation', () => {
    expect(name).toBe('tool-enterprise-media')
    expect(inject).toEqual(['attachments', 'enterpriseModelGateway', 'tools'])
  })

  it('edits the most recent conversation image by default', async () => {
    const { definition, editImage, readImage, saveImages, sourceImage } = fixture(
      [{ data: PNG, mediaType: 'image/png' }],
      ['edited.png'],
    )
    const older = { ...sourceImage, attachmentId: brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`) }
    const value = await definition.execute(
      { prompt: '  Make the background blue  ', model: ' image-model ', size: ' 1024x1024 ', sourcePosition: 1 },
      editExec([older, sourceImage]),
    )
    expect(readImage).toHaveBeenCalledWith(sourceImage, expect.any(AbortSignal))
    expect(editImage).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'Make the background blue',
      model: 'image-model',
      size: '1024x1024',
      images: [{ data: PNG, mediaType: 'image/png', name: 'source.png' }],
    }))
    expect(saveImages.mock.calls[0]?.[0][0]).toMatchObject({ name: 'edited-image-1.png' })
    expect(value).toMatchObject({
      model: 'image-model',
      prompt: 'Make the background blue',
      size: '1024x1024',
      images: [{ name: 'edited.png' }],
    })
    expect(definition.output.render({ prompt: 'Make the background blue', sourcePosition: 1 }, value)[0]).toEqual({
      type: 'text',
      text: 'Edited 1 image with image-model at 1024x1024.',
    })
  })

  it('selects an older image and reports missing source images', async () => {
    const { definition, editImage, readImage, sourceImage } = fixture([{ data: PNG, mediaType: 'image/png' }])
    const older = { ...sourceImage, attachmentId: brandString<AttachmentId>(`sha256:${'c'.repeat(64)}`) }
    await definition.execute({ prompt: 'Change the sky', sourcePosition: 2 }, editExec([older, sourceImage]))
    expect(readImage).toHaveBeenCalledWith(older, expect.any(AbortSignal))
    editImage.mockClear()
    await expect(definition.execute({ prompt: 'Change the sky', sourcePosition: 1 }, editExec([])))
      .rejects.toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(editImage).not.toHaveBeenCalled()
  })

  it('requires a live Session for conversation image lookup', async () => {
    const { definition, editImage } = fixture([])
    await expect(definition.execute(
      { prompt: 'Change the sky', sourcePosition: 1 },
      { signal: new AbortController().signal },
    )).rejects.toMatchObject({ name: 'ToolContextUnavailableError', code: 'TOOL_CONTEXT_UNAVAILABLE' })
    expect(editImage).not.toHaveBeenCalled()
  })

  it('generates a video, saves its bytes, and renders a file block', async () => {
    const { videoDefinition, generateVideo, saveFile } = fixture([])
    expect(videoDefinition.description).toContain(
      'Use this tool for any request to generate, create, or animate a video or moving scene',
    )
    expect(videoDefinition.parameters.properties.model?.description).toContain('such as wan3.0-video')
    expect(videoDefinition.parameters.properties.seconds?.description)
      .toContain('Set the duration requested by the user')
    const value = await videoDefinition.execute(
      { prompt: '  A red ball rolls  ', model: ' video-model ', size: ' 1280*720 ', seconds: 2 },
      { signal: new AbortController().signal },
    )
    expect(generateVideo).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'A red ball rolls',
      model: 'video-model',
      size: '1280*720',
      seconds: 2,
    }))
    expect(generateVideo.mock.calls[0]?.[0].signal).toBeInstanceOf(AbortSignal)
    expect(saveFile).toHaveBeenCalledWith({
      data: Uint8Array.of(1, 2, 3),
      name: 'generated-video-1.mp4',
    })
    expect(value).toEqual({
      model: 'video-model',
      prompt: 'A red ball rolls',
      size: '1280*720',
      seconds: 2,
      taskId: 'video-task',
      videos: [{
        attachmentId: `sha256:${'a'.repeat(64)}`,
        mediaType: 'video/mp4',
        bytes: 3,
        name: 'generated-video-1.mp4',
      }],
    })
    expect(videoDefinition.output.presentationMeta({}, value)).toEqual({
      model: 'video-model',
      prompt: 'A red ball rolls',
      size: '1280*720',
      seconds: 2,
      taskId: 'video-task',
      videos: [{
        attachmentId: `sha256:${'a'.repeat(64)}`,
        mediaType: 'video/mp4',
        bytes: 3,
        name: 'generated-video-1.mp4',
      }],
    })
    expect(videoDefinition.output.render({}, value)).toEqual([
      {
        type: 'text',
        text: 'Generated 1 video with video-model at 1280*720 for 2 seconds.',
      },
      {
        type: 'file',
        attachment: {
          attachmentId: `sha256:${'a'.repeat(64)}`,
          name: 'generated-video-1.mp4',
          bytes: 3,
        },
      },
    ])
    expect(videoDefinition.isConcurrencySafe({ prompt: 'A red ball rolls' })).toBe(true)
  })

  it.each([
    [{ prompt: ' ' }, 'prompt must not be empty'],
    [{ prompt: 'x'.repeat(8_001) }, 'prompt exceeds 8000 characters'],
    [{ prompt: 'x', model: ' ' }, 'model must contain 1 through 200 characters'],
    [{ prompt: 'x', size: 'bad\nsize' }, 'size must contain 1 through 64 printable characters'],
    [{ prompt: 'x', seconds: 1 }, 'seconds must be -1 or an integer from 2 through 30'],
    [{ prompt: 'x', seconds: 31 }, 'seconds must be -1 or an integer from 2 through 30'],
  ] as const)('rejects invalid video arguments %#', async (args, message) => {
    const { videoDefinition, generateVideo } = fixture([])
    let error: Error | undefined
    try {
      await videoDefinition.execute(args, { signal: new AbortController().signal })
    } catch (value) {
      error = value as Error
    }
    expect(error).toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(error?.message).toContain(message)
    expect(generateVideo).not.toHaveBeenCalled()
  })

  it('uses catalog defaults and WebM naming when video controls are absent', async () => {
    const { videoDefinition, generateVideo } = fixture([], [], {
      data: Uint8Array.of(4, 5),
      mediaType: 'video/webm',
      taskId: 'video-default',
    })
    const value = await videoDefinition.execute(
      { prompt: 'A dramatic sky' },
      { signal: new AbortController().signal },
    )
    expect(generateVideo).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'A dramatic sky',
    }))
    expect(generateVideo.mock.calls[0]?.[0].signal).toBeInstanceOf(AbortSignal)
    expect(value).toEqual({
      model: 'video-model',
      prompt: 'A dramatic sky',
      taskId: 'video-default',
      videos: [{
        attachmentId: `sha256:${'a'.repeat(64)}`,
        mediaType: 'video/webm',
        bytes: 2,
        name: 'generated-video-1.webm',
      }],
    })
    expect(videoDefinition.output.presentationMeta({}, value)).toEqual({
      model: 'video-model',
      prompt: 'A dramatic sky',
      taskId: 'video-default',
      videos: [{
        attachmentId: `sha256:${'a'.repeat(64)}`,
        mediaType: 'video/webm',
        bytes: 2,
        name: 'generated-video-1.webm',
      }],
    })
    expect(videoDefinition.output.render({}, value)[0]).toEqual({
      type: 'text',
      text: 'Generated 1 video with video-model.',
    })
  })

  it('does not call video generation after caller cancellation', async () => {
    const { videoDefinition, generateVideo } = fixture([])
    const controller = new AbortController()
    controller.abort(new DOMException('cancelled', 'AbortError'))
    await expect(videoDefinition.execute({ prompt: 'A red ball' }, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(generateVideo).not.toHaveBeenCalled()
  })

  it('passes optional request fields, names every supported media type, and renders revisions', async () => {
    const images: GeneratedImage[] = [
      { data: PNG, mediaType: 'image/png', revisedPrompt: 'A red square' },
      { data: PNG, mediaType: 'image/jpeg' },
      { data: PNG, mediaType: 'image/webp' },
      { data: PNG, mediaType: 'image/gif' },
    ]
    const { definition, generateImage, saveImages } = fixture(images, [undefined, 'custom.jpg', 'custom.webp', 'custom.gif'])
    const value = await definition.execute(
      { prompt: '  Draw a red square  ', model: ' image-model ', size: ' 1024x1024 ' },
      { signal: new AbortController().signal },
    )
    const request = generateImage.mock.calls[0]?.[0]
    expect(request).toMatchObject({
      prompt: 'Draw a red square',
      model: 'image-model',
      size: '1024x1024',
    })
    expect(request?.signal).toBeInstanceOf(AbortSignal)
    expect(saveImages.mock.calls[0]?.[0].map(input => input.mediaType)).toEqual([
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    ])
    expect(value).toMatchObject({
      prompt: 'Draw a red square',
      size: '1024x1024',
      images: [
        { name: 'generated-image-1.png', revisedPrompt: 'A red square' },
        { name: 'custom.jpg' },
        { name: 'custom.webp' },
        { name: 'custom.gif' },
      ],
    })
    expect(definition.output.presentationMeta({}, value)).toEqual({
      model: 'image-model',
      prompt: 'Draw a red square',
      size: '1024x1024',
    })
    const rendered = definition.output.render({}, value)
    expect(rendered).toHaveLength(6)
    expect(rendered[0]).toEqual({
      type: 'text',
      text: 'Generated 4 images with image-model at 1024x1024.',
    })
    expect(rendered.some(block => Reflect.get(block, 'text') === 'Revised prompt: A red square')).toBe(true)
    const unnamed = definition.output.render({}, {
      model: 'image-model',
      prompt: 'No name',
      images: [{
        attachmentId: `sha256:${'f'.repeat(64)}`,
        mediaType: 'image/png',
        bytes: 8,
        width: 1,
        height: 1,
      }],
    })
    expect(unnamed[1]).not.toHaveProperty('name')
    expect(definition.isConcurrencySafe({ prompt: 'A red square' })).toBe(true)
  })

  it('uses catalog defaults and fallback names when optional fields are absent', async () => {
    const { definition, generateImage } = fixture([{ data: PNG, mediaType: 'image/png' }])
    const value = await definition.execute({ prompt: 'A red square' }, { signal: new AbortController().signal })
    const request = generateImage.mock.calls[0]?.[0]
    expect(request).toMatchObject({
      prompt: 'A red square',
    })
    expect(request?.signal).toBeInstanceOf(AbortSignal)
    expect(value).toMatchObject({ images: [{ name: 'generated-image-1.png' }] })
    expect(value).not.toHaveProperty('size')
    expect(definition.output.presentationMeta({}, value)).toEqual({
      model: 'image-model',
      prompt: 'A red square',
    })
    expect(definition.output.render({}, value)[0]).toEqual({
      type: 'text',
      text: 'Generated 1 image with image-model.',
    })
  })

  it.each([
    [{ prompt: ' ' }, 'prompt must not be empty'],
    [{ prompt: 'x'.repeat(8_001) }, 'prompt exceeds 8000 characters'],
    [{ prompt: 'x', model: ' ' }, 'model must contain 1 through 200 characters'],
    [{ prompt: 'x', model: 'm'.repeat(201) }, 'model must contain 1 through 200 characters'],
    [{ prompt: 'x', size: ' ' }, 'size must contain 1 through 64 printable characters'],
    [{ prompt: 'x', size: 's'.repeat(65) }, 'size must contain 1 through 64 printable characters'],
    [{ prompt: 'x', size: 'bad\nsize' }, 'size must contain 1 through 64 printable characters'],
  ] as const)('rejects invalid arguments %#', async (args, message) => {
    const { definition, generateImage } = fixture([])
    let error: Error | undefined
    try {
      await definition.execute(args, { signal: new AbortController().signal })
    } catch (value) {
      error = value as Error
    }
    expect(error).toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
    expect(error?.message).toContain(message)
    expect(generateImage).not.toHaveBeenCalled()
  })

  it('does not call the gateway after caller cancellation', async () => {
    const { definition, generateImage } = fixture([])
    const controller = new AbortController()
    controller.abort(new DOMException('cancelled', 'AbortError'))
    await expect(definition.execute({ prompt: 'A red square' }, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(generateImage).not.toHaveBeenCalled()
  })
})
