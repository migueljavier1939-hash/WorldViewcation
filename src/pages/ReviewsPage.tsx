import { useEffect, useState } from "react"

type Review = {
  id: number
  guest: string
  rating: number
  comment: string
  screenshot_url: string | null
  helpful_count: number
  date: string
}

function formatDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-PH", {
    month: "long",
    year: "numeric",
  })
}

function Stars({ rating }: { rating: number }) {
  return (
    <div className="flex gap-0.5" role="img" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((s) => (
        <span key={s} style={{ color: s <= rating ? "#F59E0B" : "#CBD5E1", fontSize: "18px", lineHeight: 1 }}>
          ★
        </span>
      ))}
    </div>
  )
}

function readLiked(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem("wv_helpful") ?? "[]")
    return Array.isArray(v) ? v.filter((n) => Number.isInteger(n)) : []
  } catch {
    return []
  }
}

function saveLiked(ids: number[]) {
  try {
    localStorage.setItem("wv_helpful", JSON.stringify(ids))
  } catch {}
}

export default function ReviewsPage() {
  const [reviews, setReviews] = useState<Review[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [broken, setBroken] = useState<number[]>([])
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null)
  const [liked, setLiked] = useState<number[]>(readLiked)
  const [counts, setCounts] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/feedback")
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status))
        return res.json()
      })
      .then((data: Review[]) => {
        if (!cancelled) setReviews(data)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Close the enlarged screenshot with Escape, and stop the page scrolling behind it
  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null)
    }
    window.addEventListener("keydown", onKey)
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = ""
    }
  }, [lightbox])

  const loading = reviews === null && !failed
  const toggleHelpful = async (r: Review) => {
  if (busy === r.id) return
  const wasLiked = liked.includes(r.id)
  const current = counts[r.id] ?? r.helpful_count
  const nextLiked = wasLiked ? liked.filter((i) => i !== r.id) : [...liked, r.id]

  // Update the screen straight away, then confirm with the server
  setBusy(r.id)
  setLiked(nextLiked)
  saveLiked(nextLiked)
  setCounts((c) => ({ ...c, [r.id]: Math.max(0, current + (wasLiked ? -1 : 1)) }))

  try {
    const res = await fetch(`/api/feedback/${r.id}/helpful`, { method: wasLiked ? "DELETE" : "POST" })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    if (typeof data.count === "number") setCounts((c) => ({ ...c, [r.id]: data.count }))
  } catch {
      // Put things back if the server didn't accept it
      setLiked(liked)
      saveLiked(liked)
      setCounts((c) => ({ ...c, [r.id]: current }))
    } finally {
      setBusy(null)
      }
  }
  const hasReviews = reviews !== null && reviews.length > 0

  return (
    <div className="pt-20 min-h-screen" style={{ background: "#FEFEFE" }}>
      <div className="py-20 px-6 text-center relative overflow-hidden" style={{ background: "linear-gradient(135deg, #023785 0%, #0092CE 100%)" }}>
        <h1 className="text-5xl md:text-6xl font-bold text-white mb-4" style={{ fontFamily: "'DM Serif Display', serif" }}>Customer Reviews</h1>
        <p className="text-blue-100 text-lg font-light">Hear what our travelers have to say.</p>
      </div>

      {loading && (
        <div className="max-w-6xl mx-auto px-6 py-16 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="rounded-3xl bg-slate-100 animate-pulse" style={{ height: "280px" }} />
          ))}
        </div>
      )}

      {failed && (
        <div className="py-32 px-6 text-center">
          <p className="text-slate-500 text-lg">We couldn't load the reviews right now. Please try again in a moment.</p>
        </div>
      )}

      {reviews !== null && reviews.length === 0 && (
        <div className="flex items-center justify-center py-32 px-6">
          <div className="text-center">
            <div className="text-6xl mb-6">⭐</div>
            <h2 className="text-2xl font-bold mb-3" style={{ fontFamily: "'DM Serif Display', serif", color: "#023785" }}>Coming Soon</h2>
            <p className="text-slate-400 max-w-sm mx-auto">We're collecting our travelers' stories. Reviews will be published here shortly.</p>
          </div>
        </div>
      )}

      {hasReviews && (
        <div className="max-w-6xl mx-auto px-6 py-16">
          <div className="columns-1 md:columns-2 lg:columns-3 gap-6">
            {reviews.map((r) => {
              const showShot = !!r.screenshot_url && !broken.includes(r.id)
              const isLiked = liked.includes(r.id)
              const count = counts[r.id] ?? r.helpful_count
              return (
                <article
                  key={r.id}
                  className="break-inside-avoid mb-6 rounded-3xl overflow-hidden bg-white"
                  style={{ border: "1px solid rgba(0,146,206,0.15)", boxShadow: "0 10px 30px rgba(2,55,133,0.08)" }}
                >
                  {showShot && (
                    <button
                      type="button"
                      onClick={() => setLightbox({ src: r.screenshot_url!, alt: `Review from ${r.guest}` })}
                      className="relative block w-full cursor-zoom-in"
                      style={{ background: "#E8F4FD" }}
                      aria-label={`View ${r.guest}'s review screenshot full size`}
                    >
                      <img
                        src={r.screenshot_url!}
                        alt={`Review from ${r.guest}`}
                        loading="lazy"
                        className="w-full"
                        style={{ maxHeight: "420px", objectFit: "cover", objectPosition: "center top" }}
                        onError={() => setBroken((b) => [...b, r.id])}
                      />
                      <span
                        className="absolute bottom-3 right-3 text-xs font-semibold px-3 py-1.5 rounded-full text-white"
                        style={{ background: "rgba(2,55,133,0.8)" }}
                      >
                        Click to enlarge
                      </span>
                    </button>
                  )}

                  <div className="p-6">
                    <Stars rating={r.rating} />
                    <p className="mt-3 text-base leading-relaxed whitespace-pre-line" style={{ color: "#334155" }}>
                      “{r.comment}”
                    </p>
                    <div className="mt-5 flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-white flex-shrink-0"
                        style={{ background: "linear-gradient(135deg, #023785, #0092CE)" }}
                      >
                        {r.guest.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold" style={{ color: "#023785" }}>{r.guest}</div>
                        <div className="text-xs text-slate-400">{formatDate(r.date)}</div>
                        <div className="mt-5 pt-4" style={{ borderTop: "1px solid rgba(0,146,206,0.12)" }}>
                          <button
                            type="button"
                            onClick={() => toggleHelpful(r)}
                            disabled={busy === r.id}
                            aria-pressed={isLiked}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-semibold transition-all hover:scale-105 disabled:opacity-60"
                            style={{
                              background: isLiked ? "#0092CE" : "rgba(0,146,206,0.08)",
                              color: isLiked ? "#FEFEFE" : "#023785",
                              border: `1px solid ${isLiked ? "#0092CE" : "rgba(0,146,206,0.25)"}`,
                            }}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill={isLiked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M7 10v12" />
                              <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
                            </svg>
                            {isLiked ? "Marked helpful" : "Helpful"}
                            {count > 0 && <span style={{ opacity: 0.85 }}>· {count}</span>}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4"
          style={{ zIndex: 100, background: "rgba(2,15,40,0.92)", backdropFilter: "blur(8px)" }}
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt}
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="absolute top-5 right-5 w-10 h-10 rounded-full flex items-center justify-center text-white"
            style={{ background: "rgba(255,255,255,0.15)", border: "1px solid rgba(255,255,255,0.3)" }}
          >
            ✕
          </button>
          <img
            src={lightbox.src}
            alt={lightbox.alt}
            className="rounded-2xl shadow-2xl"
            style={{ maxHeight: "90vh", maxWidth: "100%", objectFit: "contain" }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  )
}