import { useEffect, useMemo } from 'react'
import { CanvasTexture, DoubleSide, SRGBColorSpace } from 'three'
import type { BoxObj } from '../lib/types'
import type { PortKind } from '../engine/patchEquipment'

const COLOUR: Record<PortKind, string> = { audio: '#64c7f6', dmx: '#b591ff', power: '#ffbd66', data: '#80e4bc' }

export function PatchEquipmentMesh({ object, selected }: { object: BoxObj; selected: boolean }) {
  const { kind, ports } = object.patchEquipment!
  const { x: w, y: d, z: h } = object.size
  const floor = kind === 'floor'
  const panel = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 1024; c.height = 512
    const g = c.getContext('2d')!
    g.fillStyle = '#171b23'; g.fillRect(0, 0, c.width, c.height)
    g.fillStyle = '#e6edf3'; g.font = 'bold 30px sans-serif'; g.fillText(object.name.slice(0, 52), 26, 42)
    const columns = Math.max(1, Math.min(12, Math.ceil(ports.length / 6)))
    const rows = Math.max(1, Math.ceil(ports.length / columns))
    const width = 980 / columns, height = 420 / rows
    ports.forEach((port, i) => {
      const x = 22 + (i % columns) * width, y = 66 + Math.floor(i / columns) * height
      g.fillStyle = '#272e39'; g.fillRect(x, y, width - 3, height - 3)
      g.strokeStyle = COLOUR[port.kind]; g.lineWidth = 3
      g.beginPath()
      if (port.kind === 'audio' || port.kind === 'dmx') g.arc(x + width * .5, y + height * .39, Math.min(width, height) * .17, 0, Math.PI * 2)
      else g.rect(x + width * .36, y + height * .25, width * .28, height * .24)
      g.stroke()
      g.fillStyle = '#edf2f8'; g.font = `${Math.min(24, height * .23)}px sans-serif`
      g.textAlign = 'center'; g.fillText(port.label, x + width * .5, y + height * .73, width - 7)
      g.fillStyle = COLOUR[port.kind]; g.font = `${Math.min(17, height * .16)}px sans-serif`
      g.fillText(port.assignment || port.connector, x + width * .5, y + height * .92, width - 7)
    })
    const texture = new CanvasTexture(c)
    texture.colorSpace = SRGBColorSpace
    return texture
  }, [ports, object.name])
  useEffect(() => () => panel.dispose(), [panel])
  return <group>
    <mesh castShadow receiveShadow><boxGeometry args={[w, d, h]} /><meshStandardMaterial color={selected ? '#3875b4' : '#252c37'} metalness={.45} roughness={.56} /></mesh>
    <mesh position={floor ? [0, 0, h / 2 + .001] : [0, -d / 2 - .001, 0]} rotation={floor ? [0, 0, 0] : [Math.PI / 2, 0, 0]}>
      <planeGeometry args={[w * .94, (floor ? d : h) * .94]} /><meshBasicMaterial map={panel} side={DoubleSide} />
    </mesh>
  </group>
}
