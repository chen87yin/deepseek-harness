/** Locale dictionaries for downstream generated-media presentation. */
import {
  de as conversationDe, en as conversationEn, es as conversationEs, fr as conversationFr,
  ja as conversationJa, pt as conversationPt, ru as conversationRu, zh as conversationZh,
} from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'

/** Locale namespace owned by the downstream media UI. */
export const NS = 'enterprise.media'

const zh = {
  'video.loading': '视频加载中',
  'video.loadFailed': '视频加载失败，点击重试',
  'tool.title.generateVideo': '生成视频',
  'tool.title.generateImage': '生成图片',
  'tool.title.editImage': '编辑图片',
} as const
const en = {
  'video.loading': 'Loading video…',
  'video.loadFailed': 'Video failed to load; click to retry',
  'tool.title.generateVideo': 'Generate video',
  'tool.title.generateImage': 'Generate image',
  'tool.title.editImage': 'Edit image',
} as const
const ja = {
  'video.loading': '動画を読み込み中…',
  'video.loadFailed': '動画を読み込めませんでした。クリックで再試行',
  'tool.title.generateVideo': '動画を生成',
  'tool.title.generateImage': '画像を生成',
  'tool.title.editImage': '画像を編集',
} as const
const es = {
  'video.loading': 'Cargando vídeo…',
  'video.loadFailed': 'El vídeo no se pudo cargar; haga clic para volver a intentar',
  'tool.title.generateVideo': 'Generar vídeo',
  'tool.title.generateImage': 'Generar imagen',
  'tool.title.editImage': 'Editar imagen',
} as const
const fr = {
  'video.loading': 'Chargement de la vidéo…',
  'video.loadFailed': 'La vidéo n’a pas pu être chargée ; cliquez pour réessayer',
  'tool.title.generateVideo': 'Générer une vidéo',
  'tool.title.generateImage': 'Générer une image',
  'tool.title.editImage': 'Modifier l’image',
} as const
const de = {
  'video.loading': 'Video wird geladen…',
  'video.loadFailed': 'Video konnte nicht geladen werden; klicken Sie, um es erneut zu versuchen',
  'tool.title.generateVideo': 'Video generieren',
  'tool.title.generateImage': 'Bild generieren',
  'tool.title.editImage': 'Bild bearbeiten',
} as const
const ru = {
  'video.loading': 'Загрузка видео…',
  'video.loadFailed': 'Видео не удалось загрузить; нажмите, чтобы повторить попытку',
  'tool.title.generateVideo': 'Создать видео',
  'tool.title.generateImage': 'Создать изображение',
  'tool.title.editImage': 'Редактировать изображение',
} as const
const pt = {
  'video.loading': 'Carregando vídeo…',
  'video.loadFailed': 'O vídeo não foi carregado; clique para tentar novamente',
  'tool.title.generateVideo': 'Gerar vídeo',
  'tool.title.generateImage': 'Gerar imagem',
  'tool.title.editImage': 'Editar imagem',
} as const

export const dictionaries = {
  zh: { ...conversationZh, ...zh },
  en: { ...conversationEn, ...en },
  ja: { ...conversationJa, ...ja },
  es: { ...conversationEs, ...es },
  fr: { ...conversationFr, ...fr },
  de: { ...conversationDe, ...de },
  ru: { ...conversationRu, ...ru },
  pt: { ...conversationPt, ...pt },
}

export type EnterpriseMediaLocale = keyof typeof dictionaries.zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'enterprise.media': EnterpriseMediaLocale
  }
}
