import {samples} from './samples.mjs'
import {digest,identity} from './policy.mjs'
const el = s => document.querySelector(s)
const files = [...document.querySelectorAll('input[type=file]')]
const images = [...document.images]
const hashes = []
const button = el('button')
let epoch = 0
function reset() {
  epoch++
  button.disabled = true
  for (const box of document.querySelectorAll('[type=checkbox]')) box.checked = false
  el('output').textContent = 'Solo comparación · Sin autorización para publicar'
}
function choose() {
  reset()
  const sample = samples[el('#variant').selectedIndex]
  el('#spec').textContent = '50 × 70 cm · Borde frontal 10 % · ' + (sample.family === 'canvas' ? 'Bastidor thick · Laterales por verificar' : '4 mm · Montaje por verificar')
  el('#sku').textContent = sample.sku + '  /  ' + sample.uid
  for (const input of files) input.value = ''
  for (const img of images) { URL.revokeObjectURL(img.src); img.removeAttribute('src') }
  hashes.length = 0
  el('#view').selectedIndex = 0
  el('#template').value = el('#date').value = ''
}
el('#variant').onchange = choose
choose()
files.forEach((input,i) => {
  input.onchange = async () => {
    reset()
    hashes[i] = null
    const img = images[i]
    URL.revokeObjectURL(img.src)
    img.removeAttribute('src')
    const file = input.files[0]
    if (!file) return
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 4194304) throw Error()
      const bytes = await file.arrayBuffer()
      const sig = String.fromCharCode(...new Uint8Array(bytes,0,12))
      if (!/^(?:\x89PNG\r\n\x1a\n|\xff\xd8\xff|RIFF[\s\S]{4}WEBP)/.test(sig)) throw Error()
      const hash = await digest(bytes)
      if (input.files[0] !== file) return
      img.src = URL.createObjectURL(file)
      await img.decode()
      if (img.naturalWidth * img.naturalHeight > 32000000) throw Error()
      if (input.files[0] === file) { hashes[i] = hash; refresh() }
    } catch {
      if (input.files[0] !== file) return
      URL.revokeObjectURL(img.src)
      img.removeAttribute('src')
      el('output').textContent = 'Imagen inválida. Usa PNG, JPEG o WebP hasta 4 MiB y 32 MP.'
    }
  }
})
function refresh() {
  const generated = el('#date').value
  button.disabled = !(hashes[0] && hashes[1] && hashes[0] !== hashes[1] &&
    el('#view').value !== 'reference' && el('#template').value.trim() &&
    generated && Date.parse(generated) <= Date.now() && el('#exact').checked && el('#rights').checked)
}
el('footer').oninput = e => {
  if (e.target.type !== 'checkbox') reset()
  refresh()
}
button.onclick = async () => {
  const start = epoch
  const spec = samples[el('#variant').selectedIndex]
  const view = el('#view').value
  const template = el('#template').value.trim()
  const key = await identity(spec,hashes[0],view,template)
  if (start !== epoch || button.disabled) return
  const data = {key,spec,view,template,previewHash:hashes[0],imageHash:hashes[1],
    generated:el('#date').value,source:'manual-export',status:'pending-review'}
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.download = 'review-'+key+'.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),1000)
}
