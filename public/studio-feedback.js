/* Shared Studio feedback and opt-in showcase submissions. No automatic artwork capture. */
(() => {
  const TOOL_IDS = new Set(['studio', 'keyframe-it', 'sprite-puppeteer', 'meshforge', 'pixelforge']);
  const TYPES = new Set(['suggestion', 'bug', 'question', 'credits']);
  const params = new URLSearchParams(location.search);
  const build = document.querySelector('meta[name="studio-build"]')?.content || 'unknown';
  const key = document.querySelector('meta[name="studio-feedback-key"]')?.content?.trim() || '';
  const readFile = file => new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve({ name: file.name, type: file.type, dataUrl: String(reader.result) }); reader.onerror = () => reject(new Error(`Could not read “${file.name}”.`)); reader.readAsDataURL(file);
  });
  const secureUrl = (value, label, optional = false) => {
    if (!value && optional) return '';
    try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password) return url.href; } catch { }
    throw new Error(`${label} must be a public https:// link.`);
  };
  async function post(url, payload) {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || `The service returned HTTP ${response.status}.`);
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('The request timed out. Your message is still here; please try again.');
      throw error;
    } finally { clearTimeout(timer); }
  }
  for (const form of document.querySelectorAll('[data-studio-form]')) {
    const showcase = form.dataset.studioForm === 'showcase', status = form.querySelector('[data-form-status]'), button = form.querySelector('button[type="submit"]'), picker = form.querySelector('[data-form-files]'), list = form.querySelector('[data-form-file-list]');
    let files = [], links = null, busy = false;
    const message = (text, state = '') => { status.textContent = text; status.dataset.state = state; };
    if (!key) { button.disabled = true; message('Message delivery is not configured yet. Please try again later.', 'error'); }
    if (!showcase) {
      if (TOOL_IDS.has(params.get('tool'))) form.elements.tool.value = params.get('tool');
      if (TYPES.has(params.get('type'))) form.elements.kind.value = params.get('type');
      form.querySelector('[data-form-context]').textContent = `Studio build: ${build}\nPage: /feedback\nBrowser: ${navigator.userAgent}`;
    }
    const drawFiles = () => {
      list.replaceChildren();
      files.forEach((file, index) => {
        const item = document.createElement('li'), label = document.createElement('span'), remove = document.createElement('button');
        label.textContent = `${file.name} · ${Math.max(1, Math.round(file.size / 1024))} KB`; remove.type = 'button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${file.name}`);
        remove.onclick = () => { files.splice(index, 1); links = null; drawFiles(); }; item.append(label, remove); list.append(item);
      });
    };
    picker.onchange = () => {
      const selected = [...picker.files], allowed = showcase ? /\.(png|jpe?g|webp|gif)$/i : /\.(png|jpe?g|webp|gif|json|zip|atlas|skel|txt)$/i;
      picker.value = '';
      if (selected.length > 3 || selected.reduce((sum, file) => sum + file.size, 0) > 3 * 1024 * 1024) return message('Choose up to 3 files with a combined size of 3 MB or less. Your previous selection is unchanged.', 'error');
      if (selected.some(file => !allowed.test(file.name) || !file.size)) return message('Please choose a supported, non-empty file. Your previous selection is unchanged.', 'error');
      files = selected; links = null; drawFiles(); message('Selected files stay on your device until you send this form.');
    };
    const remix = form.querySelector('[data-remix-permission]');
    if (remix) remix.onchange = () => {
      const field = form.querySelector('[data-remix-field]'), input = field.querySelector('input');
      field.hidden = !remix.checked; input.disabled = !remix.checked; input.required = remix.checked;
    };
    form.onsubmit = async event => {
      event.preventDefault(); if (busy || !key || !form.reportValidity()) return;
      const data = new FormData(form), text = String(data.get('message') || '').trim(), email = String(data.get('email') || '').trim();
      if (data.get('website')) return message('Please leave the website field empty.', 'error');
      if (!text) return message('Please write a message first.', 'error');
      if (navigator.onLine === false) return message('You appear to be offline. Your message is still here; reconnect and try again.', 'error');
      let payload;
      try {
        if (showcase) {
          const selectedTools = data.getAll('tools').filter(id => TOOL_IDS.has(id) && id !== 'studio');
          if (!selectedTools.length) throw new Error('Choose at least one Studio tool used in your project.');
          if (!data.get('publication_consent')) throw new Error('Please confirm permission to feature the work before submitting.');
          if (!String(data.get('title') || '').trim() || !String(data.get('creator') || '').trim()) throw new Error('Add a project title and the public creator name you want us to use.');
          const project = secureUrl(String(data.get('project_url') || ''), 'The project link'), creator = secureUrl(String(data.get('creator_url') || ''), 'The creator link', true);
          const remixAllowed = data.get('remix_permission') === 'on', remixUrl = remixAllowed ? secureUrl(String(data.get('remix_url') || ''), 'The editable project link') : '';
          payload = { kind: 'showcase_submission', subject: `[Keyframe.it showcase] ${String(data.get('title')).slice(0, 100)}`, title: String(data.get('title')).trim(), public_creator_credit: String(data.get('creator')).trim(), project_url: project, creator_url: creator || '(not provided)', tools_used: selectedTools.join(', '), message: text, publication_consent: 'Creator explicitly confirmed permission to publish the submitted preview, title, description, tools, public credit and links after manual review.', consent_recorded_at: new Date().toISOString(), remix_permission: remixAllowed ? 'Explicit permission requested for the provided editable project link.' : 'No remix permission granted.', editable_project_url: remixUrl || '(not provided)', review_status: 'Unreviewed submission — do not publish automatically', app_context: `Page: /showcase\nStudio build: ${build}` };
        } else {
          const tool = String(data.get('tool')), kind = String(data.get('kind'));
          if (!TOOL_IDS.has(tool) || !TYPES.has(kind)) throw new Error('Choose a listed tool and message type.');
          payload = { kind, tool, subject: `[Keyframe.it ${tool} ${kind}] ${text.slice(0, 60)}`, message: text, app_context: data.get('include_context') ? `Page: /feedback\nTool: ${tool}\nStudio build: ${build}\nBrowser: ${navigator.userAgent}` : '(browser context omitted by sender)' };
        }
      } catch (error) { message(error.message, 'error'); return; }
      busy = true; const controls = [...form.querySelectorAll('input,textarea,select,button')].map(element => [element, element.disabled]); controls.forEach(([element]) => { element.disabled = true; });
      message(files.length ? 'Uploading the files you selected…' : 'Sending your message…');
      try {
        if (files.length && !links) {
          const result = await post('/api/feedback', { files: await Promise.all(files.map(readFile)) });
          if (!result.ok || result.skipped || result.links?.length !== files.length || result.links.some(link => !/^https:\/\//.test(link.url))) throw new Error('The selected files could not all be uploaded. Your message has not been sent. Remove attachments or try again.');
          links = result.links;
        }
        message('Sending your message…');
        const result = await post('https://api.web3forms.com/submit', { access_key: key, from_name: 'Keyframe.it Studio', replyto: email || undefined, reply_email: email || '(not provided)', ...payload, attachments: links?.length ? links.map(link => `${link.name} (${link.kb} KB): ${link.url}`).join('\n') : '(none)' });
        if (!result.success) throw new Error(result.message || 'The message service did not confirm delivery.');
        form.reset(); files = []; links = null; drawFiles();
        if (remix) { form.querySelector('[data-remix-field]').hidden = true; const input = form.elements.remix_url; input.required = false; input.disabled = true; }
        message(showcase ? 'Thank you — your submission was sent for review. It has not been published. We’ll use your email only if we need to follow up.' : 'Thank you — your message was sent. If you included an email, we can reply there.', 'success');
      } catch (error) { message(`Could not send: ${error.message} Your message and selected files are still here.`, 'error'); }
      finally {
        controls.forEach(([element, disabled]) => { element.disabled = disabled; });
        if (remix && !remix.checked) form.elements.remix_url.disabled = true;
        busy = false;
      }
    };
  }
  const filters = document.querySelector('[data-update-filters]');
  if (filters) filters.onclick = event => {
    const button = event.target.closest('[data-update-filter]'); if (!button) return;
    const tool = button.dataset.updateFilter; let count = 0;
    for (const entry of document.querySelectorAll('[data-update-tools]')) { entry.hidden = tool !== 'all' && !entry.dataset.updateTools.split(' ').includes(tool); if (!entry.hidden) count++; }
    for (const option of filters.querySelectorAll('button')) option.setAttribute('aria-pressed', String(option === button));
    document.querySelector('[data-update-status]').textContent = `${count} update${count === 1 ? '' : 's'} shown`;
  };
})();
