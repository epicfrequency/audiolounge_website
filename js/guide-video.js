document.querySelectorAll('[data-guide-video]').forEach((button) => {
  const id = button.dataset.guideVideo;
  const section = button.closest('.guide-video');
  const player = section?.querySelector('.guide-video-player');
  const title = section?.querySelector('h2');
  if (!/^[A-Za-z0-9_-]{11}$/.test(id) || !player || !title) return;

  button.hidden = false;
  button.addEventListener('click', () => {
    if (player.querySelector('iframe')) return;
    const iframe = document.createElement('iframe');
    iframe.title = title.textContent.trim() + ' — YouTube video tutorial';
    iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0';
    iframe.loading = 'lazy';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allow = 'accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    player.append(iframe);
    player.hidden = false;
    button.textContent = 'Video loaded';
    button.disabled = true;
    iframe.focus();
  }, { once: true });
});
