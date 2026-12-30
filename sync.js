const crypto = require('crypto');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET', 'POST'].includes(req.method))
    return res.status(405).json({
      error: 'Method not allowed'
    });

  const {
    GITHUB_TOKEN,
    GITHUB_REPO,
    TRACKER_PASSWORD
  } = process.env;

  if (!GITHUB_TOKEN || !GITHUB_REPO || !TRACKER_PASSWORD)
    return res.status(503).json({
      error: 'Server setup incomplete'
    });

  const a = Buffer.from(
    String(req.headers['x-tracker-password'] || '')
  );

  const b = Buffer.from(TRACKER_PASSWORD);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return res.status(401).json({
      error: 'Incorrect password'
    });

  if (!/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPO))
    return res.status(503).json({
      error: 'Invalid repository'
    });

  const url =
    'https://api.github.com/repos/' +
    GITHUB_REPO +
    '/contents/backup.json';

  const headers = {
    Authorization: 'Bearer ' + GITHUB_TOKEN,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'egg-tracker'
  };

  try {
    if (req.method === 'GET') {
      const r = await fetch(
        url + '?t=' + Date.now(),
        { headers, cache: 'no-store' }
      );

      if (r.status === 404)
        return res.status(200).json({
          data: null,
          sha: null
        });

      if (!r.ok)
        return res.status(502).json({
          error: 'GitHub read failed (' + r.status + ')'
        });

      const f = await r.json();

      if (!f.content)
        throw Error('Invalid backup');

      return res.status(200).json({
        data: JSON.parse(
          Buffer.from(f.content, 'base64').toString('utf8')
        ),
        sha: f.sha
      });
    }

    const { data, sha } = req.body || {};

    if (
      !data ||
      data.app !== 'egg-business-manager' ||
      !data.data ||
      !Array.isArray(data.data.orders) ||
      !Array.isArray(data.data.expenses) ||
      !(sha === null || typeof sha === 'string')
    )
      return res.status(400).json({
        error: 'Invalid backup'
      });

    const content = Buffer.from(
      JSON.stringify(data, null, 2)
    ).toString('base64');

    const r = await fetch(url, {
      method: 'PUT',
      headers: {
        ...headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        message: 'Update tracker backup',
        content,
        ...(sha ? { sha } : {})
      })
    });

    if (r.status === 409 || r.status === 422)
      return res.status(409).json({
        error: 'Cloud changed. Fetch latest before saving.'
      });

    if (!r.ok)
      return res.status(502).json({
        error: 'GitHub write failed (' + r.status + ')'
      });

    const f = await r.json();

    return res.status(200).json({
      sha: f.content.sha
    });

  } catch (e) {
    return res.status(502).json({
      error: 'Could not access cloud backup'
    });
  }
};
