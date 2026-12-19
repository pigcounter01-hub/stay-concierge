import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { useI18n } from '../lib/i18n'
import { escapeHtml } from '../lib/security'

interface Props {
  url: string
  label: string
  fileName: string
}

/** 숙소/가전 QR. 인쇄용 PNG 다운로드와 인쇄를 제공한다. */
export default function QrCode({ url, label, fileName }: Props) {
  const { locale, t } = useI18n()
  const [dataUrl, setDataUrl] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(url, { width: 512, margin: 2 })
      .then((value) => {
        if (!cancelled) setDataUrl(value)
      })
      .catch(() => {
        if (!cancelled) setError(t('qrCreateFailed'))
      })
    return () => {
      cancelled = true
    }
  }, [url, t])

  function printQr() {
    const win = window.open('', '_blank')
    if (!win) {
      // 팝업이 막히면 무반응으로 두지 않고 PNG 다운로드 대안을 알린다.
      setError(t('qrPrintBlocked'))
      return
    }
    setError('')
    // label에는 숙소명·안내 제목 같은 사용자 입력이 들어가므로 반드시 이스케이프한다.
    const safeLabel = escapeHtml(label)
    win.document.write(
      `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${safeLabel}</title></head><body style="text-align:center;font-family:sans-serif">` +
        `<h1>${safeLabel}</h1><img src="${escapeHtml(dataUrl)}" alt="${safeLabel} QR" style="width:320px;height:320px" />` +
        `<p>${escapeHtml(url)}</p><script>window.onload=()=>window.print()</script></body></html>`,
    )
    win.document.close()
    win.opener = null
  }

  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border p-3 text-center">
      <p className="text-sm font-semibold break-all">{label}</p>
      {dataUrl ? (
        <img src={dataUrl} alt={`${label} QR`} className="h-36 w-36" />
      ) : (
        <p className="py-8 text-sm text-neutral-600">{t('qrCreating')}</p>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-800 break-words">
          {error}
        </p>
      )}
      <p className="max-w-full text-xs break-all text-neutral-500">{url}</p>
      <div className="flex flex-wrap justify-center gap-2 text-sm">
        {dataUrl && (
          <a
            href={dataUrl}
            download={fileName}
            className="rounded-lg border px-3 py-1.5 font-semibold"
          >
            {t('pngDownload')}
          </a>
        )}
        <button
          type="button"
          onClick={printQr}
          disabled={!dataUrl}
          className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
        >
          {t('print')}
        </button>
      </div>
    </div>
  )
}
