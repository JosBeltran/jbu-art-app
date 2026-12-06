'use client'

import { useEffect, useState } from 'react'
import { Select, SelectItem, InlineNotification } from '@carbon/react'
import { supabase } from '@/lib/supabaseClient'
import { ARTWORK_KINDS, artworkKindLabel } from '@/lib/artworkIdentity'
import { useI18n } from '@/components/I18nProvider'

export default function ArtworkIdentityFields({ kind, artistId, onKindChange, onArtistChange }) {
  const { t } = useI18n()
  const [artists, setArtists] = useState([])
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    async function load() {
      const { data, error } = await supabase.from('artist_profiles')
        .select('profile_id, display_name').order('display_name').limit(500)
      if (!active) return
      setFailed(Boolean(error))
      setArtists(data || [])
    }
    void load().catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [])
  return <>
    <Select id="artwork_kind" labelText={t('Tipo de obra', 'Artwork kind')} value={kind} onChange={e => onKindChange(e.target.value)}>
      {ARTWORK_KINDS.map(value => <SelectItem key={value} value={value} text={artworkKindLabel(value, t)} />)}
    </Select>
    <Select id="artist_profile_id" labelText={t('Artista creador', 'Artist author')} value={artistId} onChange={e => onArtistChange(e.target.value)}>
      <SelectItem value="" text={t('Sin autor asignado', 'Unassigned author')} />
      {artistId && !artists.some(a => a.profile_id === artistId) && <SelectItem value={artistId} text={t('Autor actual', 'Current author')} />}
      {artists.map(a => <SelectItem key={a.profile_id} value={a.profile_id} text={a.display_name || a.profile_id} />)}
    </Select>
    {failed && <InlineNotification kind="error" lowContrast hideCloseButton title={t('No se pudieron cargar los artistas', 'Could not load artists')} />}
  </>
}