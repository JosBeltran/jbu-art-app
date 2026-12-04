'use client'

import Link from 'next/link'
import { ArrowRight } from '@carbon/icons-react'
import { useI18n } from '@/components/I18nProvider'
import { JBUPageHeader, JBUSection } from '@/components/jbu/JBUEditorial'
import OptimizedImg from '@/components/media/OptimizedImg'
import { artistField, splitParagraphs } from '@/lib/artistProfile'
import styles from './ArtistProfile.module.css'

/**
 * Página pública de un artista. El diseño lo controla la plataforma y el
 * artista solo aporta contenido (artist_profiles); las obras llegan ya
 * filtradas por la elegibilidad pública del catálogo.
 */
export default function ArtistProfile({ artist, works = [] }) {
  const { t, lang } = useI18n()
  if (!artist) return null

  const name = artist.display_name
  const location = artistField(artist, 'location', lang)
  const title = artistField(artist, 'about_title', lang)
  const paragraphs = splitParagraphs(artistField(artist, 'biography', lang))
  const hasImage = Boolean(artist.profile_image_url)

  const meta = [
    location && { key: t('Estudio', 'Studio'), value: location },
    artist.contact_email && {
      key: t('Contacto directo', 'Direct contact'),
      value: <a href={`mailto:${artist.contact_email}`} className={styles.metaLink}>{artist.contact_email}</a>,
    },
    artist.website_url && {
      key: t('Sitio web', 'Website'),
      value: <a href={artist.website_url} target="_blank" rel="noreferrer" className={styles.metaLink}>{artist.website_url.replace(/^https?:\/\//, '')}</a>,
    },
    artist.instagram_url && {
      key: 'Instagram',
      value: <a href={artist.instagram_url} target="_blank" rel="noreferrer" className={styles.metaLink}>{artist.instagram_url.replace(/^https?:\/\//, '')}</a>,
    },
  ].filter(Boolean)

  return (
    <div className={styles.page}>
      <JBUPageHeader
        label={t('El artista', 'The artist')}
        title={name}
        intro={location ? t(`Artista contemporáneo · ${location}`, `Contemporary artist · ${location}`) : undefined}
      />

      <JBUSection className={styles.profileSection}>
        <div className={`${styles.profileGrid} ${hasImage ? '' : styles.profileGridNoImage}`}>
          {hasImage && (
            <figure className={styles.portrait}>
              <OptimizedImg
                src={artist.profile_image_url}
                alt={t(`Retrato de ${name}`, `Portrait of ${name}`)}
                sizes="(max-width: 671px) 100vw, 40vw"
                variant="large"
                priority
                className={styles.portraitImage}
              />
            </figure>
          )}

          <div className={styles.editorial}>
            {title && <h2 className={styles.aboutTitle}>{title}</h2>}
            <div className={styles.biography}>
              {paragraphs.map((p, i) => <p key={i}>{p}</p>)}
            </div>

            {meta.length > 0 && (
              <dl className={styles.meta}>
                {meta.map((item) => (
                  <div key={item.key} className={styles.metaItem}>
                    <dt className={styles.metaKey}>{item.key}</dt>
                    <dd className={styles.metaValue}>{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
      </JBUSection>

      <JBUSection
        label={t('Obra disponible', 'Available work')}
        title={t('Obras de ' + name, `Work by ${name}`)}
        className={styles.worksSection}
      >
        {works.length === 0 ? (
          <p className={styles.empty}>{t('Aún no hay obras publicadas.', 'No published work yet.')}</p>
        ) : (
          <ul className={styles.worksGrid}>
            {works.map((work) => (
              <li key={work.id} className={styles.workCard}>
                <Link href={`/artwork/${work.sku}`} className={styles.workLink}>
                  <div className={styles.workFrame}>
                    {work.primary_image_url ? (
                      <OptimizedImg
                        src={work.primary_image_url}
                        alt={lang === 'en' ? work.title_en || work.title : work.title}
                        sizes="(max-width: 671px) 100vw, (max-width: 1055px) 50vw, 33vw"
                        variant="medium"
                        className={styles.workImage}
                      />
                    ) : (
                      <div className={styles.workPlaceholder} aria-hidden />
                    )}
                  </div>
                  <div className={styles.workBody}>
                    <h3 className={styles.workTitle}>
                      {lang === 'en' ? work.title_en || work.title : work.title}
                    </h3>
                    <p className={styles.workMeta}>
                      {[
                        lang === 'en' ? work.medium_en || work.medium : work.medium,
                        work.year,
                      ].filter(Boolean).join(' · ')}
                    </p>
                    <span className={styles.workCta}>
                      {t('Ver la obra', 'View artwork')}
                      <ArrowRight size={16} aria-hidden />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </JBUSection>
    </div>
  )
}
