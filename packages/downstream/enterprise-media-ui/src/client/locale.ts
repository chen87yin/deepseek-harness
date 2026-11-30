/** Locale dictionaries for downstream generated-media presentation. */

/** Locale namespace owned by the downstream media UI. */
export const NS = 'enterprise.media'

const zh = {
  'video.loading': '视频加载中',
  'video.loadFailed': '视频加载失败，点击重试',
  'tool.title.generateVideo': '生成视频',
  'tool.title.generateImage': '生成图片',
  'tool.title.editImage': '编辑图片',
  'tool.arguments': '参数',
  'tool.output': '输出',
  'image.openOriginal': '查看原图',
  'image.openOriginalLabel': '{label}，点击查看原图',
  'image.loadFailed': '图片加载失败，点击重试',
  'image.loading': '图片加载中…',
  'image.preview': '原图预览',
  'image.closePreview': '关闭原图预览',
} as const
const en = {
  'video.loading': 'Loading video…',
  'video.loadFailed': 'Video failed to load; click to retry',
  'tool.title.generateVideo': 'Generate video',
  'tool.title.generateImage': 'Generate image',
  'tool.title.editImage': 'Edit image',
  'tool.arguments': 'Arguments',
  'tool.output': 'Output',
  'image.openOriginal': 'View original',
  'image.openOriginalLabel': '{label}, click to view original',
  'image.loadFailed': 'Image failed to load; click to retry',
  'image.loading': 'Loading image…',
  'image.preview': 'Original image preview',
  'image.closePreview': 'Close original image preview',
} as const
const ja = {
  'video.loading': '動画を読み込み中…',
  'video.loadFailed': '動画を読み込めませんでした。クリックで再試行',
  'tool.title.generateVideo': '動画を生成',
  'tool.title.generateImage': '画像を生成',
  'tool.title.editImage': '画像を編集',
  'tool.arguments': '引数',
  'tool.output': '出力',
  'image.openOriginal': '元の画像を表示',
  'image.openOriginalLabel': '{label}、クリックで元の画像を表示',
  'image.loadFailed': '画像を読み込めませんでした。クリックで再試行',
  'image.loading': '画像を読み込み中…',
  'image.preview': '元の画像のプレビュー',
  'image.closePreview': '元の画像のプレビューを閉じる',
} as const
const es = {
  'video.loading': 'Cargando vídeo…',
  'video.loadFailed': 'El vídeo no se pudo cargar; haga clic para volver a intentar',
  'tool.title.generateVideo': 'Generar vídeo',
  'tool.title.generateImage': 'Generar imagen',
  'tool.title.editImage': 'Editar imagen',
  'tool.arguments': 'Argumentos',
  'tool.output': 'Salida',
  'image.openOriginal': 'Ver original',
  'image.openOriginalLabel': '{label}, haga clic para ver el original',
  'image.loadFailed': 'La imagen no se pudo cargar; haga clic para volver a intentar',
  'image.loading': 'Cargando imagen…',
  'image.preview': 'Vista previa de la imagen original',
  'image.closePreview': 'Cerrar vista previa de la imagen original',
} as const
const fr = {
  'video.loading': 'Chargement de la vidéo…',
  'video.loadFailed': 'La vidéo n’a pas pu être chargée ; cliquez pour réessayer',
  'tool.title.generateVideo': 'Générer une vidéo',
  'tool.title.generateImage': 'Générer une image',
  'tool.title.editImage': 'Modifier l’image',
  'tool.arguments': 'Arguments',
  'tool.output': 'Sortie',
  'image.openOriginal': "Voir l'original",
  'image.openOriginalLabel': "{label}, cliquez pour voir l'original",
  'image.loadFailed': "L'image n'a pas pu être chargée ; cliquez pour réessayer",
  'image.loading': "Chargement de l'image…",
  'image.preview': "Aperçu de l'image originale",
  'image.closePreview': "Fermer l'aperçu de l'image d'origine",
} as const
const de = {
  'video.loading': 'Video wird geladen…',
  'video.loadFailed': 'Video konnte nicht geladen werden; klicken Sie, um es erneut zu versuchen',
  'tool.title.generateVideo': 'Video generieren',
  'tool.title.generateImage': 'Bild generieren',
  'tool.title.editImage': 'Bild bearbeiten',
  'tool.arguments': 'Argumente',
  'tool.output': 'Ausgabe',
  'image.openOriginal': 'Original ansehen',
  'image.openOriginalLabel': '{label}, klicken Sie, um das Original anzuzeigen',
  'image.loadFailed': 'Bild konnte nicht geladen werden; klicken Sie, um es erneut zu versuchen',
  'image.loading': 'Bild wird geladen…',
  'image.preview': 'Originalbildvorschau',
  'image.closePreview': 'Originalbildvorschau schließen',
} as const
const ru = {
  'video.loading': 'Загрузка видео…',
  'video.loadFailed': 'Видео не удалось загрузить; нажмите, чтобы повторить попытку',
  'tool.title.generateVideo': 'Создать видео',
  'tool.title.generateImage': 'Создать изображение',
  'tool.title.editImage': 'Редактировать изображение',
  'tool.arguments': 'Аргументы',
  'tool.output': 'Результат',
  'image.openOriginal': 'Посмотреть оригинал',
  'image.openOriginalLabel': '{label}, нажмите, чтобы посмотреть оригинал',
  'image.loadFailed': 'Изображение не удалось загрузить; нажмите, чтобы повторить попытку',
  'image.loading': 'Загрузка изображения…',
  'image.preview': 'Предварительный просмотр исходного изображения',
  'image.closePreview': 'Закрыть предварительный просмотр исходного изображения',
} as const
const pt = {
  'video.loading': 'Carregando vídeo…',
  'video.loadFailed': 'O vídeo não foi carregado; clique para tentar novamente',
  'tool.title.generateVideo': 'Gerar vídeo',
  'tool.title.generateImage': 'Gerar imagem',
  'tool.title.editImage': 'Editar imagem',
  'tool.arguments': 'Argumentos',
  'tool.output': 'Saída',
  'image.openOriginal': 'Ver original',
  'image.openOriginalLabel': '{label}, clique para ver o original',
  'image.loadFailed': 'A imagem não foi carregada; clique para tentar novamente',
  'image.loading': 'Carregando imagem…',
  'image.preview': 'Visualização da imagem original',
  'image.closePreview': 'Fechar visualização da imagem original',
} as const

/** Locale dictionaries keyed by the browser locale names used by the Client. */
export const dictionaries = { zh, en, ja, es, fr, de, ru, pt }

/** Keys owned by the downstream generated-media locale namespace. */
export type EnterpriseMediaLocale = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'enterprise.media': EnterpriseMediaLocale
  }
}
