import { NextRequest } from "next/server"

/* ── POST /api/instagram/fetch ──
 * Uses Instagram session cookies to fetch followers via Instagram's
 * internal API. Paginates automatically with delays to avoid rate limits.
 * Does not fetch following.
 *
 * Body: { cookies: { sessionid, csrftoken, ds_user_id } }
 * Returns: SSE stream
 */

const APP_ID = "936619743392459"
const MAX_PAGES = 50
const PAGE_SIZE = 200

function send(controller: ReadableStreamDefaultController, type: string, data: any) {
  try {
    const encoder = new TextEncoder()
    controller.enqueue(encoder.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`))
  } catch {}
}

async function igFetch(url: string, cookies: any, signal?: AbortSignal, retries = 5): Promise<any> {
  const cookieStr = [
    `sessionid=${cookies.sessionid}`,
    `csrftoken=${cookies.csrftoken}`,
    `ds_user_id=${cookies.ds_user_id}`,
  ].join("; ")

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) return null
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0",
          Accept: "*/*",
          "Accept-Language": "en-US,en;q=0.9",
          "x-csrftoken": cookies.csrftoken,
          "x-ig-app-id": APP_ID,
          "x-requested-with": "XMLHttpRequest",
          Origin: "https://www.instagram.com",
          Referer: "https://www.instagram.com/",
          Cookie: cookieStr,
        },
        signal,
      })

      const text = await res.text()

      if (text.trim().startsWith("<")) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 5000))
          continue
        }
        return null
      }

      const data = JSON.parse(text)

      if (data.message === "login_required" || data.status === "fail") {
        if (attempt < retries) {
          const wait = Math.min(30000 * Math.pow(2, attempt), 120000)
          await new Promise((r) => setTimeout(r, wait))
          continue
        }
        return null
      }

      return data
    } catch (err: any) {
      if (err?.name === "AbortError" || signal?.aborted) return null
      if (attempt >= retries) return null
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)))
    }
  }
  return null
}

async function fetchList(
  cookies: any,
  userId: string,
  kind: "followers" | "following",
  controller: ReadableStreamDefaultController,
  signal: AbortSignal,
): Promise<{ items: any[]; truncated: boolean; stoppedEarly: boolean }> {
  const items: any[] = []
  let nextMaxId: string | null = null
  let truncated = false
  let stoppedEarly = false

  for (let i = 0; i < MAX_PAGES; i++) {
    if (signal.aborted) break

    let url = `https://i.instagram.com/api/v1/friendships/${userId}/${kind}/?count=${PAGE_SIZE}`
    if (nextMaxId) url += `&max_id=${encodeURIComponent(nextMaxId)}`

    const data = await igFetch(url, cookies, signal)
    if (!data) {
      if (!signal.aborted && items.length === 0) stoppedEarly = true
      else if (!signal.aborted && nextMaxId) stoppedEarly = true
      break
    }

    const users = data.users || []
    items.push(...users)

    send(controller, "progress", { phase: kind, count: items.length })
    send(controller, "log", { text: `📥 ${items.length} ${kind} fetched...` })

    nextMaxId = data.next_max_id || null
    if (!nextMaxId) break

    if (i === MAX_PAGES - 1) {
      truncated = true
      break
    }

    const delay = 3000 + Math.random() * 7000
    await new Promise((r) => setTimeout(r, delay))
  }

  return { items, truncated, stoppedEarly }
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { cookies } = body

  if (!cookies?.sessionid) {
    return new Response(JSON.stringify({ error: "Missing sessionid cookie" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })
  }

  const stream = new ReadableStream({
    start: async (controller) => {
      try {
        if (req.signal.aborted) {
          try { controller.close() } catch {}
          return
        }

        send(controller, "log", { text: "🔍 Getting user info..." })

        const infoUrl = "https://www.instagram.com/api/v1/users/web_profile_info/"
        const infoData = await igFetch(infoUrl, cookies, req.signal)
        let userId = cookies.ds_user_id || ""
        let myUsername = ""

        if (infoData?.data?.user) {
          userId = infoData.data.user.id || userId
          myUsername = infoData.data.user.username || ""
          send(controller, "log", { text: `👤 @${myUsername} (ID: ${userId})` })
        } else {
          send(controller, "log", { text: `⚠️ Using user ID from cookie: ${userId}` })
        }

        if (!userId) {
          send(controller, "error", { message: "Could not determine user ID." })
          try { controller.close() } catch {}
          return
        }

        if (req.signal.aborted) {
          try { controller.close() } catch {}
          return
        }

        send(controller, "log", { text: "📡 Fetching followers..." })
        const followersResult = await fetchList(cookies, userId, "followers", controller, req.signal)
        if (req.signal.aborted) {
          try { controller.close() } catch {}
          return
        }

        if (followersResult.truncated) {
          send(controller, "log", {
            text: `⚠️ Followers truncated at ${followersResult.items.length} (hit ${MAX_PAGES}-page cap). Use Smart Collect for larger lists.`,
          })
        }
        if (followersResult.stoppedEarly && followersResult.items.length === 0) {
          send(controller, "error", { message: "Could not fetch followers — session may be expired or rate-limited." })
          try { controller.close() } catch {}
          return
        }
        if (followersResult.stoppedEarly) {
          send(controller, "log", {
            text: `⚠️ Followers fetch stopped early at ${followersResult.items.length} (possible rate limit).`,
          })
        }
        send(controller, "log", { text: `✅ ${followersResult.items.length} followers fetched` })

        send(controller, "done", {
          followers: followersResult.items,
          following: [],
          followersCount: followersResult.items.length,
          followingCount: 0,
          truncated: followersResult.truncated,
          stoppedEarly: followersResult.stoppedEarly,
          username: myUsername,
          userId,
          fetchedAt: new Date().toISOString(),
        })

        try { controller.close() } catch {}
      } catch (err: any) {
        if (!req.signal.aborted) {
          send(controller, "error", { message: err.message || "Unknown error" })
        }
        try { controller.close() } catch {}
      }
    },
  })

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  })
}
