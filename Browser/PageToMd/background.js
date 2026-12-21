const baseNames = new Map();

// Имя задаётся только здесь: при активном onDeterminingFilename браузер игнорирует filename из downloads.download.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const baseName = baseNames.get(item.url);
  if (!baseName) return;
  const extension = item.filename.match(/\.\w+$/)?.[0] ?? '';
  suggest({ filename: baseName + extension, conflictAction: 'overwrite' });
});

function waitForDownload(id) {
  return new Promise(resolve => {
    const check = async () => {
      const [item] = await chrome.downloads.search({ id });
      if (item.state === 'in_progress') return;
      chrome.downloads.onChanged.removeListener(check);
      resolve(item);
    };
    chrome.downloads.onChanged.addListener(check);
    check();
  });
}

async function download(url, baseName) {
  baseNames.set(url, baseName);
  const item = await waitForDownload(await chrome.downloads.download({ url, saveAs: false }));
  baseNames.delete(url);
  return item;
}

async function downloadImage(url, baseName) {
  const item = await download(url, baseName);
  return item.state === 'complete' ? item.filename.split(/[\\/]/).pop() : url;
}

async function toDataUrl(text) {
  const bytes = new Uint8Array(await new Blob([text]).arrayBuffer());
  return `data:text/markdown;base64,${bytes.toBase64()}`;
}

chrome.action.onClicked.addListener(async tab => {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['lib/readability.js', 'lib/turndown.js', 'gfm_exports.js', 'lib/turndown_plugin_gfm.js', 'content.js'],
  });
  const { name, images } = result;
  const folder = images.length ? `${name}/` : '';

  const files = await Promise.all(images.map(({ url }, index) => downloadImage(url, `${folder}image_${index + 1}`)));
  const markdown = images.reduce((text, { token }, index) => text.replaceAll(token, files[index]), result.markdown);
  await download(await toDataUrl(markdown), folder + name);
});
