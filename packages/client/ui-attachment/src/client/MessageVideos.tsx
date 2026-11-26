/** Generated-video player driven by the owning Tool row's authorized loader. */
import { useCallback, useEffect, useState } from 'react'
import type { VideoAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { MessageVideoLoader } from '@deepseek-ai/dsh-client-ui-conversation/client'
import css from './MessageVideos.module.css'

type MessageVideosProps = PropsRuntime<'tool.call.generated-videos'> & PropsLocale<'conversation'>

function VideoItem({ video, loadVideo, t }: {
  video: VideoAttachmentRef
  loadVideo: MessageVideoLoader
  t: MessageVideosProps['t']
}) {
  const [source, setSource] = useState<string | null>(() => loadVideo.peek?.(video) ?? null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => { setAttempt(value => value + 1) }, [])
  useEffect(() => {
    let live = true
    setFailed(false)
    setSource(loadVideo.peek?.(video) ?? null)
    void loadVideo(video).then((url) => {
      if (live) setSource(url)
    }, () => {
      if (live) setFailed(true)
    })
    return () => { live = false }
  }, [attempt, loadVideo, video])

  if (failed) {
    return (
      <button type="button" className={css.error} onClick={retry}>
        {t('video.loadFailed')}
      </button>
    )
  }
  if (source === null) {
    return <div className={css.loading} role="status">{t('video.loading')}</div>
  }
  return (
    <video
      className={css.video}
      src={source}
      controls
      preload="metadata"
      aria-label={video.name}
    />
  )
}

/**
 * Render generated videos in result order with loading, retry, and native playback controls.
 * @param props - generated video references, authorized loader, alignment, and locale.
 * @returns the generated-video gallery.
 */
export function MessageVideos({ videos, loadVideo, align, t }: MessageVideosProps) {
  if (videos.length === 0) return null
  return (
    <div className={css.gallery} data-align={align}>
      {videos.map(video => (
        <VideoItem key={`${video.attachmentId}:${video.mediaType}`} video={video} loadVideo={loadVideo} t={t} />
      ))}
    </div>
  )
}
