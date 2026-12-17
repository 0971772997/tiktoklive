import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchYouTube, YouTubeRateLimitError } from '../src/youtube.js';

test('YouTube search caches results and coalesces identical requests', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  const video = {
    videoRenderer: {
      videoId: 'XFkzRNyygfk',
      title: { simpleText: 'Creep' },
      lengthText: { simpleText: '3:56' },
      ownerText: { simpleText: 'Radiohead' }
    }
  };
  globalThis.fetch = async () => {
    calls++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(`var ytInitialData = ${JSON.stringify(video)}`, { status: 200 });
  };

  try {
    const [first, concurrent] = await Promise.all([
      searchYouTube('creep radiohead cache test'),
      searchYouTube('creep radiohead cache test')
    ]);
    const cached = await searchYouTube('creep radiohead cache test');

    assert.equal(calls, 1);
    assert.equal(first[0].videoId, 'XFkzRNyygfk');
    assert.deepEqual(concurrent, first);
    assert.deepEqual(cached, first);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('YouTube search skips full movies, trailers, and episodes but keeps music videos', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  const video = (videoId, title) => ({
    videoRenderer: {
      videoId,
      title: { simpleText: title },
      lengthText: { simpleText: '3:56' },
      ownerText: { simpleText: 'Radiohead' }
    }
  });
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(`var ytInitialData = ${JSON.stringify({
      results: [
        video('movieclip01', 'Creep - Full Movie'),
        video('trailer0001', 'Creep Official Trailer'),
        video('episode0001', 'Tập 2 : Ngọc Kem và Việt Thạch Thất'),
        video('musicvideo1', 'Creep (Official Music Video)')
      ]
    })}`, { status: 200 });
  };

  try {
    const results = await searchYouTube('unique instrumental-only search test', 3);
    assert.deepEqual(results.map((result) => result.videoId), ['musicvideo1']);
    assert.match(new URL(requestedUrl).searchParams.get('search_query'), /music$/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('YouTube 429 respects Retry-After and fails fast during cooldown', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('', {
      status: 429,
      headers: calls === 1 ? { 'retry-after': '120' } : {}
    });
  };

  try {
    await assert.rejects(searchYouTube('unique rate limit test'), (error) => {
      assert.ok(error instanceof YouTubeRateLimitError);
      assert.match(error.message, /HTTP 429/);
      assert.match(error.message, /2 phút/);
      return true;
    });

    await assert.rejects(searchYouTube('another query during cooldown'), (error) => {
      assert.ok(error instanceof YouTubeRateLimitError);
      return true;
    });
    assert.equal(calls, 1);

    Date.now = () => originalNow() + 3 * 60 * 1000;
    await assert.rejects(searchYouTube('unique rate limit escalation test'), (error) => {
      assert.ok(error instanceof YouTubeRateLimitError);
      assert.match(error.message, /4 phút/);
      return true;
    });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
  }
});
