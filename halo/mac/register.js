document.getElementById('halo-registration')?.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const dac = form.elements.dac.value.trim();
  const email = form.elements.email.value.trim();
  if (!dac || !email) return;
  const subject = 'HALO Mac Beta registration';
  const body = 'Please notify me when the HALO Mac 2.0 Beta download is available.\n\nDAC brand & model: ' + dac + '\nEmail address: ' + email;
  window.location.href = 'mailto:support@audiolounge.app?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
});
