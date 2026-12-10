import { useState } from 'react'
import { fitInside } from '../../canvas/pictureAspect'
import type { AssetCard } from '../../model/types'
import { useAssetUrl } from '../useAssetUrl'
import { Loading } from './Loading'

export function ImagePreview({ card, onDims }: { card: AssetCard; onDims?: (w: number, h: number) => void }) {
  const { url, error } = useAssetUrl(card.path, card.mime)
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  if (!url) return <Loading error={error} />
  return (
    <div className="flex h-full w-full items-center justify-center rounded-[inherit]">
      {/* sized to the picture itself, so a card of another shape still rounds the picture and not the empty space around it */}
      <img
        src={url}
        alt={card.name}
        draggable={false}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget
          setDims({ w, h })
          onDims?.(w, h)
        }}
        className="shrink-0 rounded-[inherit] object-contain"
        style={dims ? fitInside(card, dims) : { width: '100%', height: '100%' }}
      />
    </div>
  )
}
