export const draftAgentMessages = {
  en: {
    name: "Lese draft assistant", scope: "Allow the assistant to change the title and add one text item per request to this local draft. Leaving the page or replacing the draft ends the grant.",
    grant: "Allow draft edits", revoke: "Revoke access", requestedTitle: "Title to apply", run: "Set title and add text",
    locked: "Permission required.", loading: "Loading the local runtime…", ready: "Ready.", running: "Editing and checking the draft…",
    verified: "Title and text item verified in the page and draft model.", failed: "Could not verify this request. Check the current draft before trying again.",
    unsupported: "This browser needs WebAssembly JS Promise Integration to run the assistant.", loadFailed: "Could not load the local Lese runtime.", report: "Execution report",
  },
  "zh-CN": {
    name: "Lese 草稿助手", scope: "允许助手在每次执行时修改此本地草稿的标题，并添加一个文本项。离开页面或替换整份草稿后授权失效。",
    grant: "允许编辑本稿", revoke: "撤销授权", requestedTitle: "要写入的标题", run: "修改标题并添加文本项",
    locked: "等待授权。", loading: "正在加载本地运行时…", ready: "已就绪。", running: "正在编辑并核对草稿…",
    verified: "已从页面和草稿模型核对标题和文本项。", failed: "未能验证此次请求。重试前请检查当前草稿。",
    unsupported: "运行助手需要浏览器支持 WebAssembly JS Promise Integration。", loadFailed: "无法加载本地 Lese 运行时。", report: "执行报告",
  },
  es: {
    name: "Asistente de borradores Lese", scope: "Permite que el asistente cambie el título y añada un elemento de texto por solicitud a este borrador local. El permiso termina al salir de la página o reemplazar el borrador.",
    grant: "Permitir la edición", revoke: "Revocar el permiso", requestedTitle: "Título que se aplicará", run: "Cambiar el título y añadir texto",
    locked: "Se necesita permiso.", loading: "Cargando el entorno local…", ready: "Listo.", running: "Editando y comprobando el borrador…",
    verified: "El título y el elemento de texto se han comprobado en la página y en el modelo del borrador.", failed: "No se pudo verificar la solicitud. Compruebe el borrador antes de volver a intentarlo.",
    unsupported: "El asistente requiere un navegador con WebAssembly JS Promise Integration.", loadFailed: "No se pudo cargar el entorno local de Lese.", report: "Informe de ejecución",
  },
  ja: {
    name: "Lese 下書きアシスタント", scope: "このローカル下書きのタイトル変更と、リクエストごとにテキスト項目を1件追加する操作を許可します。ページを離れるか下書きを置き換えると許可は終了します。",
    grant: "下書きの編集を許可", revoke: "許可を取り消す", requestedTitle: "適用するタイトル", run: "タイトルを変更してテキストを追加",
    locked: "許可が必要です。", loading: "ローカルランタイムを読み込み中…", ready: "準備完了。", running: "下書きを編集して確認中…",
    verified: "ページと下書きモデルの両方でタイトルとテキスト項目を確認しました。", failed: "リクエストを確認できませんでした。再試行前に下書きを確認してください。",
    unsupported: "アシスタントには WebAssembly JS Promise Integration 対応ブラウザーが必要です。", loadFailed: "ローカルの Lese ランタイムを読み込めませんでした。", report: "実行レポート",
  },
  ko: {
    name: "Lese 초안 도우미", scope: "요청할 때마다 이 로컬 초안의 제목을 바꾸고 텍스트 항목 한 개를 추가하도록 허용합니다. 페이지를 떠나거나 초안을 교체하면 권한이 만료됩니다.",
    grant: "초안 편집 허용", revoke: "권한 철회", requestedTitle: "적용할 제목", run: "제목 변경 및 텍스트 추가",
    locked: "권한이 필요합니다.", loading: "로컬 런타임을 불러오는 중…", ready: "준비되었습니다.", running: "초안을 편집하고 확인하는 중…",
    verified: "페이지와 초안 모델에서 제목과 텍스트 항목을 확인했습니다.", failed: "요청을 확인하지 못했습니다. 다시 시도하기 전에 초안을 확인하세요.",
    unsupported: "도우미를 사용하려면 WebAssembly JS Promise Integration 지원 브라우저가 필요합니다.", loadFailed: "로컬 Lese 런타임을 불러오지 못했습니다.", report: "실행 보고서",
  },
};
