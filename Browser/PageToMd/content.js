(async () => {
  const MIN_IMAGE_SIZE = 100;
  const MAX_NAME_LENGTH = 80;

  function getSelectedContent(selection) {
    const root = document.createElement('div');
    root.append(selection.getRangeAt(0).cloneContents());
    root.querySelectorAll('img').forEach(image => image.setAttribute('src', image.src));
    root.querySelectorAll('a[href]').forEach(link => link.setAttribute('href', link.href));
    return { title: document.title, root };
  }

  function getRenderedChildren(node) {
    if (node.shadowRoot) return node.shadowRoot.childNodes;
    if (node.nodeName === 'SLOT') return node.assignedNodes({ flatten: true });
    return node.childNodes;
  }

  function isHidden(node) {
    return node.nodeType === Node.ELEMENT_NODE && getComputedStyle(node).display === 'none';
  }

  function isIcon(image) {
    return image.complete && Math.max(image.width, image.height) < MIN_IMAGE_SIZE;
  }

  function cloneVisible(node, page) {
    const clone = page.importNode(node, false);
    if (node.nodeName === 'A') clone.setAttribute('href', node.href);
    if (node.nodeName === 'IMG') clone.setAttribute('src', isIcon(node) ? '' : node.currentSrc || node.src);
    for (const child of getRenderedChildren(node)) {
      if (!isHidden(child)) clone.append(cloneVisible(child, page));
    }
    return clone;
  }

  function getPageContent() {
    const page = document.implementation.createHTMLDocument(document.title);
    page.body.replaceWith(cloneVisible(document.body, page));
    page.querySelectorAll('nav, aside, footer').forEach(node => node.remove());

    const articles = page.querySelectorAll('article');
    const root = articles.length === 1 ? articles[0] : page.querySelector('main');
    if (root) return { title: document.title, root };

    const article = new Readability(page, {
      keepClasses: true,
      serializer: node => node,
    }).parse();
    return { title: article.title, root: article.content };
  }

  function wrapMultilineCode(root) {
    root.querySelectorAll('code').forEach(code => {
      const isMultiline = code.querySelector('br') || code.textContent.trim().includes('\n');
      if (!isMultiline || code.closest('pre')) return;
      const pre = document.createElement('pre');
      code.replaceWith(pre);
      pre.append(code);
    });
  }

  function normalizeCodeBlocks(root) {
    root.querySelectorAll('pre').forEach(pre => {
      const classes = [pre.parentElement, pre, pre.querySelector('code')].map(node => node?.className).join(' ');
      const language = classes.match(/\b(?:lang|language|highlight-source)-(\S+)/)?.[1];
      pre.querySelectorAll('br').forEach(lineBreak => lineBreak.replaceWith('\n'));

      const code = document.createElement('code');
      code.textContent = pre.textContent;
      if (language) code.className = `language-${language}`;
      pre.replaceChildren(code);
    });
  }

  async function getFullSizeUrl(image) {
    const source = image.getAttribute('src');
    const link = image.closest('a')?.getAttribute('href');
    if (!link?.startsWith(`${location.origin}/`) || !/\.(png|jpe?g|webp|gif)$/i.test(new URL(link).pathname)) return source;

    const response = await fetch(link);
    response.body.cancel();
    return response.headers.get('content-type').startsWith('image/') ? link : source;
  }

  async function extractImages(root) {
    const tokens = new Map();
    for (const image of root.querySelectorAll('img:not([src=""])')) {
      const url = await getFullSizeUrl(image);
      if (!tokens.has(url)) tokens.set(url, `page_to_md_image_${tokens.size + 1}_`);
      image.setAttribute('src', tokens.get(url));
      image.removeAttribute('title');
    }
    return [...tokens].map(([url, token]) => ({ url, token }));
  }

  function removeNoise(root) {
    root.querySelectorAll('script, style, noscript, svg, button').forEach(node => node.remove());
    root.querySelectorAll('img[src=""]').forEach(image => image.replaceWith(image.alt && `[image: ${image.alt}]`));
    root.querySelectorAll('a').forEach(link => link.replaceWith(...link.childNodes));
    root.querySelectorAll('table :is(h1, h2, h3, h4, h5, h6)').forEach(heading => heading.replaceWith(...heading.childNodes));
    root.querySelectorAll('table, table *').forEach(node => {
      node.getAttributeNames()
        .filter(name => !['colspan', 'rowspan', 'src', 'alt'].includes(name))
        .forEach(name => node.removeAttribute(name));
    });
  }

  function toMarkdown(root) {
    const service = new TurndownService({
      headingStyle: 'atx',
      hr: '---',
      br: '',
      codeBlockStyle: 'fenced',
    });
    service.use(turndownPluginGfm.gfm);
    service.escape = text => text;
    service.addRule('compactListItem', {
      filter: 'li',
      replacement: (content, item) => {
        const list = item.parentNode;
        const marker = list.nodeName === 'OL' ? `${list.start + [...list.children].indexOf(item)}. ` : '- ';
        return `${marker}${content.trim().replace(/\n{2,}/g, '\n').replace(/\n/g, '\n  ')}\n`;
      },
    });
    return service.turndown(root);
  }

  function toFileName(title) {
    return title.replace(/[\\/:*?"<>|~\p{C}]+/gu, '_').slice(0, MAX_NAME_LENGTH).replace(/^[\s.]+|[\s.]+$/g, '');
  }

  const selection = getSelection();
  const { title, root } = selection.isCollapsed ? getPageContent() : getSelectedContent(selection);
  wrapMultilineCode(root);
  normalizeCodeBlocks(root);
  const images = await extractImages(root);
  removeNoise(root);
  return {
    name: toFileName(title),
    markdown: `# ${title}\n${location.href}\n\n${toMarkdown(root)}\n`,
    images,
  };
})();
