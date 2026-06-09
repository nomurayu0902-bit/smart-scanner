'use client'
import { useState, useRef, useEffect, useCallback } from 'react'

// ─── Types ────────────────────────────────────────────────────────────────
type Tab = 'scan' | 'history' | 'settings'
type ScanType = 'document' | 'business_card'
type Format = 'jpeg' | 'pdf' | 'both'
type Provider = 'google_drive' | 'dropbox' | 'onedrive' | 'icloud'

interface Page { id: string; dataUrl: string; createdAt: string }
interface BusinessCard {
  name?: string; company?: string; title?: string
  phone?: string[]; email?: string[]; address?: string; website?: string
}
interface ScanRecord {
  id: string; name: string; type: ScanType; pages: Page[]
  format: Format; createdAt: string; businessCard?: BusinessCard
  uploadedTo: string[]
}
interface CloudAccount { provider: Provider; email: string }

const PROVIDER_LABELS: Record<Provider, string> = {
  google_drive: 'Google Drive', dropbox: 'Dropbox',
  onedrive: 'OneDrive', icloud: 'iCloud Drive',
}
const PROVIDER_COLORS: Record<Provider, string> = {
  google_drive: '#4285F4', dropbox: '#0061FF',
  onedrive: '#0078D4', icloud: '#3B82F6',
}

// ─── Storage helpers ──────────────────────────────────────────────────────
function loadRecords(): ScanRecord[] {
  try { return JSON.parse(localStorage.getItem('scan_records') || '[]') } catch { return [] }
}
function saveRecords(r: ScanRecord[]) {
  localStorage.setItem('scan_records', JSON.stringify(r))
}
function loadAccounts(): CloudAccount[] {
  try { return JSON.parse(localStorage.getItem('cloud_accounts') || '[]') } catch { return [] }
}
function saveAccounts(a: CloudAccount[]) {
  localStorage.setItem('cloud_accounts', JSON.stringify(a))
}

// ─── OCR via Claude API ───────────────────────────────────────────────────
async function extractBusinessCard(dataUrl: string, apiKey: string): Promise<BusinessCard> {
  const base64 = dataUrl.split(',')[1]
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: 'claude-opus-4-5', max_tokens: 1024,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
        { type: 'text', text: `名刺から全情報を抽出してください。JSON形式のみで返答:
{"name":"氏名","company":"会社名","title":"役職","phone":["電話番号"],"email":["メール"],"address":"住所","website":"URL"}` }
      ]}]
    })
  })
  const data = await res.json()
  try {
    const text = data.content?.[0]?.text ?? '{}'
    return JSON.parse(text.replace(/```json|```/g, '').trim())
  } catch { return {} }
}

// ─── Main App ─────────────────────────────────────────────────────────────
export default function App() {
  const [tab, setTab] = useState<Tab>('scan')
  const [records, setRecords] = useState<ScanRecord[]>([])
  const [accounts, setAccounts] = useState<CloudAccount[]>([])
  const [apiKey, setApiKey] = useState('')

  // Camera state
  const [cameraOpen, setCameraOpen] = useState(false)
  const [scanType, setScanType] = useState<ScanType>('document')
  const [format, setFormat] = useState<Format>('pdf')
  const [pages, setPages] = useState<Page[]>([])
  const [processing, setProcessing] = useState(false)
  const [flash, setFlash] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  // Detail view
  const [detailRecord, setDetailRecord] = useState<ScanRecord | null>(null)

  useEffect(() => {
    setRecords(loadRecords())
    setAccounts(loadAccounts())
    setApiKey(localStorage.getItem('anthropic_api_key') || '')
  }, [])

  // ── Camera ──────────────────────────────────────────────────────────────
  const startCamera = useCallback(async (type: ScanType) => {
    setScanType(type); setPages([]); setCameraOpen(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }
      })
      streamRef.current = stream
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play() }
    } catch { alert('カメラへのアクセスを許可してください') }
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    setCameraOpen(false)
  }, [])

  const capture = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return
    const v = videoRef.current; const c = canvasRef.current
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    const dataUrl = c.toDataURL('image/jpeg', 0.85)
    const page: Page = { id: Date.now().toString(), dataUrl, createdAt: new Date().toISOString() }
    setPages(p => [...p, page])
  }, [])

  const pickFromLibrary = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = 'image/*'
    input.multiple = scanType !== 'business_card'
    input.onchange = async (e) => {
      const files = (e.target as HTMLInputElement).files
      if (!files) return
      for (const file of Array.from(files)) {
        const dataUrl = await new Promise<string>(res => {
          const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(file)
        })
        setPages(p => [...p, { id: Date.now().toString() + Math.random(), dataUrl, createdAt: new Date().toISOString() }])
      }
    }
    input.click()
  }, [scanType])

  const finishScan = useCallback(async (currentPages: Page[]) => {
    if (currentPages.length === 0) { alert('少なくとも1枚スキャンしてください'); return }
    setProcessing(true)
    try {
      let businessCard: BusinessCard | undefined
      if (scanType === 'business_card' && apiKey && currentPages[0]) {
        businessCard = await extractBusinessCard(currentPages[0].dataUrl, apiKey)
      }
      const record: ScanRecord = {
        id: 'scan_' + Date.now(),
        name: businessCard?.name ? `名刺_${businessCard.name}` : `スキャン_${new Date().toLocaleDateString('ja-JP').replace(/\//g, '')}`,
        type: scanType, pages: currentPages, format,
        createdAt: new Date().toISOString(),
        businessCard, uploadedTo: accounts.map(a => PROVIDER_LABELS[a.provider]),
      }
      const updated = [record, ...loadRecords()]
      saveRecords(updated); setRecords(updated)
      stopCamera()
      setDetailRecord(record)
    } finally { setProcessing(false) }
  }, [scanType, format, accounts, apiKey, stopCamera])

  // ── Render ───────────────────────────────────────────────────────────────
  if (detailRecord) return (
    <DetailView record={detailRecord} onBack={() => { setDetailRecord(null); setTab('history') }} />
  )

  if (cameraOpen) return (
    <CameraView
      videoRef={videoRef} canvasRef={canvasRef} pages={pages}
      format={format} setFormat={setFormat} flash={flash} setFlash={setFlash}
      scanType={scanType} processing={processing}
      onCapture={capture} onLibrary={pickFromLibrary}
      onFinish={() => finishScan(pages)} onClose={stopCamera}
    />
  )

  return (
    <div style={s.app}>
      {/* Header */}
      <div style={s.header}>
        <span style={s.headerIcon}>⬛</span>
        <span style={s.headerTitle}>SmartScanner</span>
      </div>

      {/* Tab content */}
      {tab === 'scan' && (
        <ScanTab
          onScanDoc={() => startCamera('document')}
          onScanCard={() => startCamera('business_card')}
          accounts={accounts}
        />
      )}
      {tab === 'history' && (
        <HistoryTab records={records} onSelect={setDetailRecord}
          onDelete={(id: string) => { const u = records.filter(r => r.id !== id); saveRecords(u); setRecords(u) }} />
      )}
      {tab === 'settings' && (
        <SettingsTab accounts={accounts} setAccounts={(a: CloudAccount[]) => { setAccounts(a); saveAccounts(a) }}
          apiKey={apiKey} setApiKey={(k: string) => { setApiKey(k); localStorage.setItem('anthropic_api_key', k) }} />
      )}

      {/* Bottom tab bar */}
      <div style={s.tabBar}>
        {([['scan','📷','スキャン'],['history','📄','履歴'],['settings','⚙️','設定']] as const).map(([id, icon, label]) => (
          <button key={id} style={{ ...s.tabBtn, ...(tab === id ? s.tabBtnActive : {}) }} onClick={() => setTab(id)}>
            <span style={{ fontSize: 20 }}>{icon}</span>
            <span style={{ fontSize: 10, marginTop: 2 }}>{label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Camera View ──────────────────────────────────────────────────────────
function CameraView({ videoRef, canvasRef, pages, format, setFormat, flash, setFlash, scanType, processing, onCapture, onLibrary, onFinish, onClose }: any) {
  return (
    <div style={{ ...s.app, background: '#000' }}>
      <div style={{ position: 'relative', width: '100%', flex: 1, overflow: 'hidden', maxHeight: '55vh' }}>
        <video ref={videoRef} style={{ width: '100%', height: '100%', objectFit: 'cover' }} playsInline muted />
        <canvas ref={canvasRef} style={{ display: 'none' }} />
        {/* Corners */}
        {[['top:12px;left:12px;border-top:3px solid #fff;border-left:3px solid #fff',],
          ['top:12px;right:12px;border-top:3px solid #fff;border-right:3px solid #fff'],
          ['bottom:12px;left:12px;border-bottom:3px solid #fff;border-left:3px solid #fff'],
          ['bottom:12px;right:12px;border-bottom:3px solid #fff;border-right:3px solid #fff']
        ].map((_, i) => (
          <div key={i} style={{
            position: 'absolute', width: 28, height: 28,
            ...[{ top: 12, left: 12, borderTop: '3px solid #fff', borderLeft: '3px solid #fff' },
               { top: 12, right: 12, borderTop: '3px solid #fff', borderRight: '3px solid #fff' },
               { bottom: 12, left: 12, borderBottom: '3px solid #fff', borderLeft: '3px solid #fff' },
               { bottom: 12, right: 12, borderBottom: '3px solid #fff', borderRight: '3px solid #fff' }][i]
          }} />
        ))}
        <button onClick={onClose} style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.5)', border: 'none', color: '#fff', fontSize: 20, borderRadius: '50%', width: 36, height: 36, cursor: 'pointer' }}>✕</button>
        {scanType === 'business_card' && (
          <div style={{ position: 'absolute', bottom: 12, left: '50%', transform: 'translateX(-50%)', color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>名刺を枠内に収めてください</div>
        )}
      </div>

      {/* Thumbnail strip */}
      {pages.length > 0 && (
        <div style={{ display: 'flex', gap: 8, padding: '8px 12px', background: '#1E293B', overflowX: 'auto' }}>
          {pages.map((p: Page, i: number) => (
            <div key={p.id} style={{ position: 'relative', flexShrink: 0 }}>
              <img src={p.dataUrl} style={{ width: 48, height: 60, objectFit: 'cover', borderRadius: 4 }} />
              <div style={{ position: 'absolute', bottom: 2, right: 2, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 9, padding: '1px 3px', borderRadius: 2 }}>{i + 1}</div>
            </div>
          ))}
        </div>
      )}

      {/* Controls */}
      <div style={{ background: '#0F172A', padding: 16 }}>
        {/* Format */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          {(['jpeg', 'pdf', 'both'] as Format[]).map(f => (
            <button key={f} onClick={() => setFormat(f)} style={{
              flex: 1, padding: '8px 0', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13,
              background: format === f ? '#3B82F6' : 'rgba(255,255,255,0.1)',
              color: format === f ? '#fff' : 'rgba(255,255,255,0.5)',
              fontWeight: format === f ? 600 : 400,
            }}>
              {f === 'both' ? '両方' : f.toUpperCase()}
            </button>
          ))}
        </div>

        {/* Shutter row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 16 }}>
          <button onClick={onLibrary} style={s.iconBtn}>📷</button>
          <button onClick={onCapture} disabled={processing} style={{
            width: 70, height: 70, borderRadius: '50%', background: '#fff',
            border: '3px solid rgba(255,255,255,0.4)', cursor: 'pointer', fontSize: 24,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            opacity: processing ? 0.5 : 1,
          }}>⬤</button>
          <button onClick={() => setFlash(!flash)} style={{ ...s.iconBtn, color: flash ? '#FBBF24' : '#fff' }}>⚡</button>
        </div>

        {pages.length > 0 && (
          <button onClick={onFinish} disabled={processing} style={{
            width: '100%', marginTop: 16, padding: 14, background: '#3B82F6',
            border: 'none', borderRadius: 12, color: '#fff', fontSize: 16, fontWeight: 600, cursor: 'pointer',
          }}>
            {processing ? '処理中...' : `完了 (${pages.length}ページ)`}
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Scan Tab ─────────────────────────────────────────────────────────────
function ScanTab({ onScanDoc, onScanCard, accounts }: any) {
  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 20 }}>
      <div style={{ color: '#fff', fontSize: 22, fontWeight: 700, marginBottom: 4 }}>SmartScanner</div>
      <div style={{ color: '#64748B', fontSize: 14, marginBottom: 24 }}>書類・名刺をクラウドに即保存</div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
        {[
          { icon: '📄', title: '書類をスキャン', sub: '複数ページ対応 · PDF/JPEG', color: '#3B82F6', bg: '#1E3A5F', fn: onScanDoc },
          { icon: '🪪', title: '名刺をスキャン', sub: 'AI情報抽出 · 連絡先作成', color: '#8B5CF6', bg: '#2E1F5E', fn: onScanCard },
        ].map((a, i) => (
          <button key={i} onClick={a.fn} style={{
            flex: 1, background: a.bg, border: 'none', borderRadius: 20, padding: 20,
            cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
          }}>
            <div style={{ width: 56, height: 56, borderRadius: '50%', background: a.color, fontSize: 26, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{a.icon}</div>
            <div style={{ color: a.color, fontSize: 14, fontWeight: 600 }}>{a.title}</div>
            <div style={{ color: '#94A3B8', fontSize: 11, textAlign: 'center' }}>{a.sub}</div>
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
        {(['google_drive','dropbox','onedrive','icloud'] as Provider[]).map(p => {
          const connected = accounts.find((a: CloudAccount) => a.provider === p)
          return (
            <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 4, background: '#1E293B', borderRadius: 20, padding: '5px 10px', border: `1px solid ${connected ? PROVIDER_COLORS[p] + '60' : '#334155'}` }}>
              <div style={{ width: 6, height: 6, borderRadius: '50%', background: connected ? PROVIDER_COLORS[p] : '#475569' }} />
              <span style={{ fontSize: 11, color: connected ? PROVIDER_COLORS[p] : '#64748B' }}>{PROVIDER_LABELS[p]}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── History Tab ──────────────────────────────────────────────────────────
function HistoryTab({ records, onSelect, onDelete }: any) {
  if (records.length === 0) return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' as const, alignItems: 'center', justifyContent: 'center', color: '#475569' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>📭</div>
      <div style={{ fontSize: 16 }}>スキャン履歴がありません</div>
    </div>
  )
  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
      {records.map((r: ScanRecord) => (
        <div key={r.id} onClick={() => onSelect(r)} style={{
          display: 'flex', alignItems: 'center', gap: 12, background: '#1E293B',
          borderRadius: 12, padding: 12, marginBottom: 10, cursor: 'pointer',
          border: '0.5px solid #334155',
        }}>
          <div style={{ width: 46, height: 58, background: '#0F172A', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0 }}>
            {r.pages[0] ? <img src={r.pages[0].dataUrl} style={{ width: 46, height: 58, objectFit: 'cover', borderRadius: 6 }} /> : (r.type === 'business_card' ? '🪪' : '📄')}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: '#F1F5F9', fontSize: 13, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>{r.name}</div>
            <div style={{ color: '#64748B', fontSize: 11, marginTop: 2 }}>{r.type === 'business_card' ? '名刺' : '書類'} · {new Date(r.createdAt).toLocaleDateString('ja-JP')} · {r.pages.length}ページ</div>
            {r.uploadedTo.length > 0 && <div style={{ color: '#3B82F6', fontSize: 11, marginTop: 2 }}>✓ {r.uploadedTo.join(', ')}</div>}
          </div>
          <button onClick={(e) => { e.stopPropagation(); onDelete(r.id) }} style={{ background: 'none', border: 'none', color: '#475569', cursor: 'pointer', fontSize: 16, padding: 4 }}>🗑</button>
        </div>
      ))}
    </div>
  )
}

// ─── Detail View ──────────────────────────────────────────────────────────
function DetailView({ record, onBack }: { record: ScanRecord; onBack: () => void }) {
  const bc = record.businessCard
  return (
    <div style={s.app}>
      <div style={{ ...s.header, background: '#1E293B' }}>
        <button onClick={onBack} style={{ background: 'none', border: 'none', color: '#3B82F6', fontSize: 16, cursor: 'pointer', padding: 0 }}>← 戻る</button>
        <span style={{ ...s.headerTitle, fontSize: 15 }}>{record.name}</span>
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {record.pages[0] && <img src={record.pages[0].dataUrl} style={{ width: '100%', maxHeight: 200, objectFit: 'contain', borderRadius: 12, background: '#1E293B', marginBottom: 16 }} />}
        {bc && Object.keys(bc).length > 0 && (
          <div style={{ background: '#1E293B', borderRadius: 16, padding: 20, marginBottom: 12, border: '0.5px solid #334155' }}>
            {bc.name && <div style={{ color: '#F1F5F9', fontSize: 20, fontWeight: 600, marginBottom: 4 }}>{bc.name}</div>}
            {bc.company && <div style={{ color: '#3B82F6', fontSize: 15, fontWeight: 500, marginBottom: 2 }}>{bc.company}</div>}
            {bc.title && <div style={{ color: '#94A3B8', fontSize: 13, marginBottom: 12 }}>{bc.title}</div>}
            <div style={{ height: 0.5, background: '#334155', margin: '12px 0' }} />
            {bc.phone?.map((p, i) => <a key={i} href={`tel:${p}`} style={s.infoRow}><span>📞</span><span style={{ color: '#34D399' }}>{p}</span></a>)}
            {bc.email?.map((e, i) => <a key={i} href={`mailto:${e}`} style={s.infoRow}><span>✉️</span><span style={{ color: '#60A5FA' }}>{e}</span></a>)}
            {bc.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(bc.address)}`} target="_blank" style={s.infoRow}><span>📍</span><span style={{ color: '#FBBF24' }}>{bc.address}</span></a>}
            {bc.website && <a href={bc.website.startsWith('http') ? bc.website : `https://${bc.website}`} target="_blank" style={s.infoRow}><span>🌐</span><span style={{ color: '#A78BFA' }}>{bc.website}</span></a>}
          </div>
        )}
        {record.pages.length > 1 && (
          <div style={{ background: '#1E293B', borderRadius: 12, padding: 16, border: '0.5px solid #334155' }}>
            <div style={{ color: '#94A3B8', fontSize: 12, marginBottom: 10 }}>全ページ ({record.pages.length}枚)</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
              {record.pages.map((p, i) => (
                <div key={p.id} style={{ position: 'relative' }}>
                  <img src={p.dataUrl} style={{ width: 72, height: 90, objectFit: 'cover', borderRadius: 6 }} />
                  <div style={{ position: 'absolute', top: 3, left: 3, background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 9, padding: '1px 4px', borderRadius: 3 }}>{i + 1}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Settings Tab ─────────────────────────────────────────────────────────
function SettingsTab({ accounts, setAccounts, apiKey, setApiKey }: any) {
  const [showKey, setShowKey] = useState(false)
  const providers: Provider[] = ['google_drive', 'dropbox', 'onedrive', 'icloud']

  const toggleProvider = (provider: Provider) => {
    const exists = accounts.find((a: CloudAccount) => a.provider === provider)
    if (exists) {
      setAccounts(accounts.filter((a: CloudAccount) => a.provider !== provider))
    } else {
      const email = prompt(`${PROVIDER_LABELS[provider]} のメールアドレスを入力:`)
      if (email) setAccounts([...accounts, { provider, email }])
    }
  }

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
      {/* Install guide */}
      <div style={s.settingSection}>
        <div style={s.settingTitle}>📱 スマホにインストール</div>
        <div style={{ background: '#0F172A', borderRadius: 12, padding: 14, border: '0.5px solid #334155' }}>
          {[
            { icon: '1', text: 'このページをChromeで開く' },
            { icon: '2', text: 'ブラウザメニュー（⋮）→「ホーム画面に追加」' },
            { icon: '3', text: '「追加」をタップ → アプリとして起動できます' },
          ].map((item, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, marginBottom: i < 2 ? 10 : 0, alignItems: 'flex-start' }}>
              <div style={{ width: 22, height: 22, borderRadius: '50%', background: '#3B82F6', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: '#fff', fontWeight: 600, flexShrink: 0 }}>{item.icon}</div>
              <div style={{ color: '#CBD5E1', fontSize: 13, lineHeight: 1.5 }}>{item.text}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Cloud connections */}
      <div style={s.settingSection}>
        <div style={s.settingTitle}>☁️ クラウド連携</div>
        {providers.map(p => {
          const connected = accounts.find((a: CloudAccount) => a.provider === p)
          return (
            <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 12, background: '#1E293B', borderRadius: 12, padding: 14, marginBottom: 8, border: '0.5px solid #334155' }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: PROVIDER_COLORS[p] + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
                {p === 'google_drive' ? '🔵' : p === 'dropbox' ? '📦' : p === 'onedrive' ? '🔷' : '☁️'}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ color: '#F1F5F9', fontSize: 14, fontWeight: 500 }}>{PROVIDER_LABELS[p]}</div>
                {connected ? <div style={{ color: PROVIDER_COLORS[p], fontSize: 11 }}>{connected.email}</div>
                  : <div style={{ color: '#475569', fontSize: 11 }}>未接続</div>}
              </div>
              <button onClick={() => toggleProvider(p)} style={{
                padding: '5px 12px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 500,
                background: connected ? '#FEF2F2' : PROVIDER_COLORS[p] + '20',
                color: connected ? '#DC2626' : PROVIDER_COLORS[p],
              }}>{connected ? '解除' : '接続'}</button>
            </div>
          )
        })}
        <div style={{ color: '#64748B', fontSize: 11, marginTop: 4, lineHeight: 1.5 }}>
          ※ 現在はメモとして保存。本番環境ではOAuth連携で実際にアップロードされます。
        </div>
      </div>

      {/* Claude API Key */}
      <div style={s.settingSection}>
        <div style={s.settingTitle}>🤖 Claude API（名刺OCR用）</div>
        <div style={{ background: '#1E293B', borderRadius: 12, padding: 14, border: '0.5px solid #334155' }}>
          <div style={{ color: '#94A3B8', fontSize: 12, marginBottom: 8 }}>Anthropic APIキー</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={e => setApiKey(e.target.value)}
              placeholder="sk-ant-..."
              style={{ flex: 1, background: '#0F172A', border: '0.5px solid #334155', borderRadius: 8, padding: '8px 10px', color: '#F1F5F9', fontSize: 13, outline: 'none' }}
            />
            <button onClick={() => setShowKey(!showKey)} style={{ background: '#334155', border: 'none', borderRadius: 8, color: '#94A3B8', cursor: 'pointer', padding: '0 10px' }}>
              {showKey ? '🙈' : '👁'}
            </button>
          </div>
          <div style={{ color: '#475569', fontSize: 11, marginTop: 6 }}>
            anthropic.com で取得。名刺スキャン時のAI抽出に使用します。
          </div>
        </div>
      </div>

      <div style={{ textAlign: 'center' as const, color: '#334155', fontSize: 11, marginTop: 8 }}>SmartScanner v1.0.0 — PWA</div>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────
const s: Record<string, React.CSSProperties> = {
  app: { display: 'flex', flexDirection: 'column', height: '100dvh', maxWidth: 480, margin: '0 auto', background: '#0F172A', overflow: 'hidden' },
  header: { display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: '#0F172A', borderBottom: '0.5px solid #1E293B' },
  headerIcon: { fontSize: 22, color: '#3B82F6' },
  headerTitle: { color: '#F1F5F9', fontSize: 17, fontWeight: 600, flex: 1 },
  tabBar: { display: 'flex', background: '#0F172A', borderTop: '0.5px solid #1E293B', paddingBottom: 'env(safe-area-inset-bottom)' },
  tabBtn: { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '8px 0', background: 'none', border: 'none', color: '#475569', cursor: 'pointer', gap: 2, fontSize: 11 },
  tabBtnActive: { color: '#3B82F6' },
  iconBtn: { width: 52, height: 52, borderRadius: '50%', background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 22, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  infoRow: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '0.5px solid #1E293B', textDecoration: 'none' },
  settingSection: { marginBottom: 24 },
  settingTitle: { color: '#94A3B8', fontSize: 12, fontWeight: 600, textTransform: 'uppercase' as const, letterSpacing: '0.5px', marginBottom: 10 },
}
