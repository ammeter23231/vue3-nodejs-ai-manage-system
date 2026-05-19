import { onBeforeUnmount, onMounted, ref } from 'vue'

const DESIGN_W = 1920
const DESIGN_H = 1080

export function useScreenScale() {
  const scale = ref(1)

  function update() {
    const ww = window.innerWidth / DESIGN_W
    const wh = window.innerHeight / DESIGN_H
    scale.value = Math.min(ww, wh)
  }

  onMounted(() => {
    update()
    window.addEventListener('resize', update)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', update)
  })

  return { scale, designW: DESIGN_W, designH: DESIGN_H }
}
