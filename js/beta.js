(() => {
  const form = document.querySelector('#beta-form');
  const error = document.querySelector('#form-error');
  let config, widget, token = '';
  const fail = message => { error.textContent = message; error.focus(); };
  const labels = { platform: 'Platform', status: 'Current Audio Lounge Status', player: 'Primary Music Player', format: 'Primary Audio Format', library: 'Music Library Size' };
  const names = { macos: 'macOS', ios: 'iOS & iPadOS', both: 'Both', paid: 'Paid User', free: 'Free User', new: 'New User' };
  const reasons = () => [...form.querySelectorAll('[name=reasons]:checked')];
  function updateReasons() {
    const selected = reasons();
    form.querySelectorAll('[name=reasons]').forEach(input => { input.disabled = selected.length >= 2 && !input.checked; });
    form.querySelector('[name=reasons]').setCustomValidity(selected.length ? '' : 'Choose one or two reasons.');
    document.querySelector('#reason-hint').textContent = `${selected.length} of 2 selected. Choose one or two reasons.`;
  }
  async function init() {
    try {
      const response = await fetch('/api/beta/config', { cache: 'no-store' });
      if (!response.ok) throw new Error();
      config = await response.json();
      for (const [key, labelText] of Object.entries(labels)) {
        const field = document.createElement('div'); field.className = 'beta-field';
        const label = document.createElement('label'); label.htmlFor = key; label.textContent = labelText;
        const select = document.createElement('select'); select.id = key; select.name = key; select.required = true;
        select.add(new Option('Select an answer', ''));
        config.options[key].forEach(value => select.add(new Option(names[value] || value, value)));
        field.append(label, select); document.querySelector('#survey-fields').append(field);
      }
      config.options.reasons.forEach((value, index) => {
        const choice = document.createElement('div'); choice.className = 'beta-choice';
        const input = document.createElement('input'); input.type = 'checkbox'; input.name = 'reasons'; input.value = value; input.id = `reason-${index}`; input.setAttribute('aria-describedby', 'reason-hint'); input.addEventListener('change', updateReasons);
        const label = document.createElement('label'); label.htmlFor = input.id; label.textContent = value;
        choice.append(input, label); document.querySelector('#reason-options').append(choice);
      });
      updateReasons();
      document.querySelector('#player').addEventListener('change', event => {
        const other = event.target.value === 'Other';
        document.querySelector('#other-player-field').hidden = !other;
        const input = document.querySelector('#otherPlayer'); input.disabled = !other;
      });
      window.betaTurnstileReady = () => {
        widget = window.turnstile.render('#turnstile', { sitekey: config.siteKey, action: 'beta-apply', size: 'flexible', callback: value => { token = value; }, 'expired-callback': () => { token = ''; }, 'error-callback': () => { token = ''; fail('Security check could not load. Please reload or try again later.'); } });
      };
      const script = document.createElement('script'); script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=betaTurnstileReady&render=explicit'; script.async = true; script.onerror = () => fail('Security check could not load. Please reload to try again.'); document.head.append(script);
      document.querySelector('#loading').hidden = true; form.hidden = false;
    } catch { document.querySelector('#loading').textContent = 'Applications are temporarily unavailable. Please try again later or contact support@audiolounge.app.'; }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (!token) return fail('Please complete the security check before submitting.');
    const button = document.querySelector('#submit'); button.disabled = true; button.textContent = 'Submitting…'; error.textContent = '';
    const data = Object.fromEntries(new FormData(form));
    data.reasons = reasons().map(input => input.value); data.agreed = document.querySelector('#agreed').checked;
    data.agreementVersion = config.agreementVersion; data.turnstileToken = token;
    try {
      const response = await fetch('/api/beta/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Submission failed. Please try again.');
      const messages = {
        sent: 'Your application has been saved and the email service has accepted your invitation for sending.',
        already_sent: 'An invitation was already accepted for sending to this email address. We have kept your original application and have not sent another invitation.',
        pending: 'Your application is saved, but we could not yet confirm that the invitation email was accepted for sending. We will retry automatically. If it has not arrived within 24 hours, please contact support.',
      };
      if (!messages[result.status]) throw new Error('We could not confirm the submission status. Please try again.');
      document.querySelector('#result-message').textContent = messages[result.status]; form.hidden = true;
      const panel = document.querySelector('#result'); panel.hidden = false; panel.focus();
    } catch (err) { fail(err.message || 'Network error. Please try again.'); }
    finally { token = ''; if (window.turnstile && widget !== undefined) window.turnstile.reset(widget); button.disabled = false; button.textContent = 'Join the Beta Program'; }
  });
  init();
})();
