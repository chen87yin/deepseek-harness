/** Large generated-image gallery owned by the downstream media plugin. */
import { useCallback, useEffect, useState } from 'react'
import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { GeneratedImagesOwnerProps } from './contract.ts'
import css from './GeneratedImages.module.css'

const GENERATED_IMAGE_EDGE = 560
const GENERATED_SQUARE_EDGE = 420

function generatedFit(width: number, height: number): { width: string } {
  const ratio = width / height
  const edge = ratio >= 0.9 && ratio <= 1.1 ? GENERATED_SQUARE_EDGE : GENERATED_IMAGE_EDGE
  const scale = Math.min(1, edge / width, edge / height)
  return { width: `${String(Math.max(1, Math.round(width * scale)))}px` }
}

function ImageItem({
  image, loadImage, t,
}: GeneratedImagesOwnerProps & Pick<PropsLocale<'enterprise.media'>, 't'> & {
  readonly image: GeneratedImagesOwnerProps['images'][number]
}) {
  const attachment = 'attachment' in image ? image.attachment : undefined
  const preview = 'preview' in image ? image.preview : undefined
  const [source, setSource] = useState<string | null>(() => {
    if (preview !== undefined) return preview.url
    return attachment === undefined ? null : loadImage.peek?.(attachment) ?? null
  })
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const retry = useCallback(() => { setAttempt(value => value + 1) }, [])
  const openPreview = useCallback(() => { setOpen(true) }, [])
  const closePreview = useCallback(() => { setOpen(false) }, [])
  useEffect(() => {
    if (attachment === undefined) return
    let live = true
    setFailed(false)
    setSource(loadImage.peek?.(attachment) ?? null)
    void loadImage(attachment).then((url) => {
      if (live) setSource(url)
    }, () => {
      if (live) setFailed(true)
    })
    return () => { live = false }
  }, [attempt, attachment, loadImage])

  const width = attachment?.width ?? preview?.width
  const height = attachment?.height ?? preview?.height
  const label = ('attachment' in image ? image.label : undefined)
    ?? preview?.name
    ?? attachment?.name ?? t('image.openOriginal')
  if (failed) return <button type="button" className={css.error} onClick={retry}>{t('image.loadFailed')}</button>
  if (source === null) return <div className={css.loading} role="status">{t('image.loading')}</div>
  return (
    <>
      <button
        type="button"
        className={css.frame}
        style={width === undefined || height === undefined ? undefined : generatedFit(width, height)}
        aria-label={t('image.openOriginalLabel', { label })}
        onClick={openPreview}
      >
        <img src={source} alt={label} width={width} height={height} />
      </button>
      {open && <ImageLightbox
        src={source}
        alt={label}
        labels={{ dialog: t('image.preview'), close: t('image.closePreview') }}
        onClose={closePreview}
      />}
    </>
  )
}

/**
 * Render generated images at content size with loading, retry, and preview.
 * @param props - generated image sources, authorized loader, alignment, and locale.
 * @returns the generated-image gallery.
 */
export function GeneratedImages({
  images, loadImage, align, t,
}: PropsRuntime<'tool.call.generated-images'> & PropsLocale<'enterprise.media'>) {
  if (images.length === 0) return null
  return (
    <div className={css.gallery} data-align={align}>
      {images.map((image, index) => (
        <ImageItem
          key={`${'attachment' in image ? image.attachment.attachmentId : image.preview.url}:${String(index)}`}
          image={image}
          images={images}
          loadImage={loadImage}
          align={align}
          t={t}
        />
      ))}
    </div>
  )
}
