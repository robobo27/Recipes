import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeHtmlEntities,
  extractFacebookEmbeddedMetadata,
  extractFacebookVideoId,
  extractMetaTag,
  extractTikTokEmbeddedMetadata,
  extractTikTokVideoId,
  isTikTokHostname,
  parseSrtOrVttToText,
} from '../src/extractors/webExtractor.js';
import { extractYouTubeVideoId } from '../src/extractors/youtubeExtractor.js';

test('decodeHtmlEntities decodes named, decimal, and astral hex entities', () => {
  assert.equal(decodeHtmlEntities('A &amp; B &quot;C&quot; &#39;D&#39;'), 'A & B "C" \'D\'');
  assert.equal(decodeHtmlEntities('Hot&#x2b07;&#xfe0f; &#128293; &#x1f525;'), 'Hot⬇️ 🔥 🔥');
  assert.equal(
    decodeHtmlEntities('BROWNIES &mdash; Basics With Babish &ndash; &frac12; cup @ 350&deg;F &rsquo;s'),
    'BROWNIES — Basics With Babish – ½ cup @ 350°F ’s'
  );
});

test('extractMetaTag handles both attribute orders and decodes entities in URLs', () => {
  const html = `
    <meta property="og:title" content="Crispy Wings &amp; Sauce" />
    <meta content="https://cdn.example.com/img.jpg?a=1&amp;b=2" property="og:image" />
    <meta content="Best baked wings" name="description" />
  `;
  assert.equal(extractMetaTag(html, 'property', 'og:title'), 'Crispy Wings & Sauce');
  assert.equal(
    extractMetaTag(html, 'property', 'og:image'),
    'https://cdn.example.com/img.jpg?a=1&b=2'
  );
  assert.equal(extractMetaTag(html, 'name', 'description'), 'Best baked wings');
});

test('extractFacebookVideoId parses reel, video, and watch URLs', () => {
  assert.equal(
    extractFacebookVideoId('https://www.facebook.com/reel/2116264768982682/?rdid=abc'),
    '2116264768982682'
  );
  assert.equal(
    extractFacebookVideoId('https://www.facebook.com/user/videos/9876543210/'),
    '9876543210'
  );
  assert.equal(
    extractFacebookVideoId('https://www.facebook.com/watch/?v=123456789'),
    '123456789'
  );
  assert.equal(extractFacebookVideoId('https://www.facebook.com/share/r/1L8yvBJ21T/'), null);
});

test('parseSrtOrVttToText strips headers, cue numbers, timestamps, tags, and adjacent duplicates', () => {
  const vtt = `WEBVTT

1
00:00:00.000 --> 00:00:02.500
<i>Pat the chicken wings dry</i>

2
00:00:02.500 --> 00:00:05.000
Pat the chicken wings dry

3
00:00:05.000 --> 00:00:08.000
Toss with baking powder &amp; salt.`;
  assert.equal(
    parseSrtOrVttToText(vtt),
    'Pat the chicken wings dry Toss with baking powder & salt.'
  );
});

test('extractFacebookEmbeddedMetadata isolates the target reel and ignores related reels', () => {
  const targetId = '2116264768982682';
  const otherId = '9999999999999999';
  const html = `
    <html>
      <head>
        <meta property="og:title" content="781K views &#xb7; 6.3K reactions | Fallback OG Title | CJ Eats" />
        <meta property="og:description" content="Fallback OG Description" />
        <meta property="og:image" content="https://scontent.example.com/fallback.jpg?a=1&amp;b=2" />
      </head>
      <body>
        <script type="application/json">${JSON.stringify({
          unrelated: {
            id: otherId,
            seo_llm_content: {
              title: 'Wrong Related Garlic Noodles',
              summary: 'Should not be picked!',
            },
            creation_story: {
              id: otherId,
              message: { text: 'Wrong related caption' },
              short_form_video_context: {
                video_owner: { name: 'Wrong Chef' },
              },
            },
          },
        })}</script>
        <script type="application/json">${JSON.stringify({
          payload: {
            reel: {
              id: targetId,
              seo_llm_content: {
                title: 'Crispiest Baked Chicken Wings',
                summary: 'Pat dry 2 lbs wings, toss with oil, salt, white pepper, and baking powder. Bake at 425F.',
              },
              captions_url: 'https://scontent.example.com/wings.srt?oh=1',
              preferred_thumbnail: {
                image: { uri: 'https://scontent.example.com/target-thumb.jpg?oh=2' },
              },
            },
            storyWrapper: {
              id: targetId,
              creation_story: {
                message: { text: 'The CRISPIEST Baked Chicken Wings!' },
                short_form_video_context: {
                  video_owner: { name: 'CJ Eats' },
                },
              },
            },
          },
        })}</script>
      </body>
    </html>
  `;

  const meta = extractFacebookEmbeddedMetadata(
    html,
    `https://www.facebook.com/reel/${targetId}/?rdid=xyz`
  );
  assert.ok(meta);
  assert.equal(meta.videoId, targetId);
  assert.equal(meta.title, 'Crispiest Baked Chicken Wings');
  assert.equal(
    meta.summary,
    'Pat dry 2 lbs wings, toss with oil, salt, white pepper, and baking powder. Bake at 425F.'
  );
  assert.equal(meta.caption, 'The CRISPIEST Baked Chicken Wings!');
  assert.equal(meta.author, 'CJ Eats');
  assert.equal(meta.thumbnailUrl, 'https://scontent.example.com/target-thumb.jpg?oh=2');
  assert.equal(meta.captionsUrl, 'https://scontent.example.com/wings.srt?oh=1');
});

test('extractYouTubeVideoId recognizes watch, youtu.be, and shorts URLs for auto-routing', () => {
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/abc123XYZ?si=foo'), 'abc123XYZ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/shortId99'), 'shortId99');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=bad/id'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=bad?q=1'), null);
  assert.equal(extractYouTubeVideoId('https://www.facebook.com/share/r/1L8yvBJ21T/'), null);
  assert.equal(extractYouTubeVideoId('https://www.seriouseats.com/best-wings'), null);
});

test('isTikTokHostname and extractTikTokVideoId parse TikTok hosts and video IDs', () => {
  assert.equal(isTikTokHostname('www.tiktok.com'), true);
  assert.equal(isTikTokHostname('vm.tiktok.com'), true);
  assert.equal(isTikTokHostname('tiktok.com'), true);
  assert.equal(isTikTokHostname('example.com'), false);

  assert.equal(
    extractTikTokVideoId('https://www.tiktok.com/@mersgoodeats/video/7621199925379976478?_r=1'),
    '7621199925379976478'
  );
  assert.equal(extractTikTokVideoId('https://www.tiktok.com/t/ZPNv56Gn3/'), null);
});

test('extractTikTokEmbeddedMetadata extracts multi-line description, author, thumbnail, hashtags, and English WebVTT captions', () => {
  const videoId = '7621199925379976478';
  const payload = {
    __DEFAULT_SCOPE__: {
      'webapp.video-detail': {
        itemInfo: {
          itemStruct: {
            id: videoId,
            desc: 'Fallback single-line desc',
            contents: [
              { desc: 'Salted Caramel Banana Pudding #EasterDessert' },
              { desc: '' },
              { desc: 'Ingredients:' },
              { desc: '- 2 cups cold milk' },
              { desc: '- 1 (5oz) instant vanilla pudding' },
            ],
            author: {
              nickname: 'Mers Good Eats',
              uniqueId: 'mersgoodeats',
            },
            video: {
              originCover: 'https://p16.tiktokcdn.example.com/origin.jpg',
              cover: 'https://p16.tiktokcdn.example.com/cover.jpg',
              subtitleInfos: [
                {
                  LanguageCodeName: 'spa-ES',
                  Format: 'webvtt',
                  Url: 'https://v16.tiktokcdn.example.com/es.vtt',
                },
                {
                  LanguageCodeName: 'eng-US',
                  Format: 'webvtt',
                  Url: 'https://v16.tiktokcdn.example.com/en.vtt',
                },
              ],
            },
            textExtra: [{ hashtagName: 'EasterDessert' }, { hashtagName: 'BananaPudding' }],
          },
        },
      },
    },
  };

  const html = `
    <html>
      <head>
        <title>TikTok - Make Your Day</title>
        <meta property="og:title" content="TikTok - Make Your Day" />
      </head>
      <body>
        <script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(payload)}</script>
      </body>
    </html>
  `;

  const meta = extractTikTokEmbeddedMetadata(
    html,
    `https://www.tiktok.com/@mersgoodeats/video/${videoId}`
  );
  assert.ok(meta);
  assert.equal(meta.videoId, videoId);
  assert.equal(meta.title, 'Salted Caramel Banana Pudding');
  assert.equal(meta.author, 'Mers Good Eats');
  assert.match(meta.description || '', /2 cups cold milk/);
  assert.match(meta.description || '', /\n/);
  assert.equal(meta.thumbnailUrl, 'https://p16.tiktokcdn.example.com/origin.jpg');
  assert.equal(meta.captionsUrl, 'https://v16.tiktokcdn.example.com/en.vtt');
  assert.deepEqual(meta.hashtags, ['EasterDessert', 'BananaPudding']);
});

test('extractTikTokEmbeddedMetadata ignores generic "TikTok - Make Your Day" shell when no video data exists', () => {
  const html = `
    <html>
      <head>
        <title>TikTok - Make Your Day</title>
        <meta property="og:title" content="TikTok - Make Your Day" />
        <meta name="description" content="TikTok - Make Your Day" />
      </head>
      <body></body>
    </html>
  `;
  assert.equal(
    extractTikTokEmbeddedMetadata(html, 'https://www.tiktok.com/t/ZPNv56Gn3/'),
    null
  );
});
