
// The script of the morning page. It only hides rows of the last table: without it, everything is there.
const rows = [...document.querySelectorAll('#other-notes tbody tr')];
const search = document.querySelector('#search');
const answer = document.querySelector('#answer');
const shown = document.querySelector('#shown');

function show() {
  const words = search.value.toLowerCase().split(/\s+/);
  let left = 0;
  for (const row of rows) {
    const text = row.textContent.toLowerCase();
    const fits = (answer.value === '' || row.dataset.answer === answer.value) && words.every((word) => text.includes(word));
    row.hidden = !fits;
    if (fits) left += 1;
  }
  shown.textContent = `${left} of ${rows.length} notes`;
}

search.addEventListener('input', show);
answer.addEventListener('change', show);
document.querySelector('#filter').hidden = false;
show();
