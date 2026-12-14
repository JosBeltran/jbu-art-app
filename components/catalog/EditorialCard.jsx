import Link from 'next/link'
import { ArrowUpRight } from '@carbon/icons-react'
import ArtworkImage from '@/components/ArtworkImage'
import styles from '@/app/catalog/Catalog.module.css'

/** @param {{href: string, image?: string | null, sku?: string, title: string, status?: string | null, previewNote?: string | null,
 * category?: string | null, details?: string | null, context?: string | null, price?: string | null, secondary?: import('react').ReactNode, heading?: 'h2' | 'h3', revealDetails?: boolean, preview?: import('react').ReactNode}} props */
export default function EditorialCard({ href, image, sku, title, status = null, previewNote = null, context = null, price = null, secondary = null, heading = 'h2', category = null, details = null, revealDetails = false, preview = null }) {
  const Heading = heading
  return <article className={revealDetails ? styles.imageFirstCard : styles.card}>
    <Link prefetch={revealDetails ? false : null} href={href} className={styles.cardLink}>
      <div className={styles.imageLink}>
        {preview || <ArtworkImage key={image || sku} title={title} primaryUrl={image} sku={sku} className={styles.image}
          sizes="(max-width: 600px) 94vw, (max-width: 1055px) 46vw, 30vw" />}
      </div>
      {!revealDetails && category && <p className={styles.cardCategory}>{category}</p>}
      <div className={styles.caption}>
        <Heading className={styles.cardTitle}>{title}</Heading>
        {status && <span className={styles.cardStatus}>{status}</span>}
        <ArrowUpRight size={16} aria-hidden="true" />
      </div>
      {previewNote && <p className={styles.cardPreviewNote}>{previewNote}</p>}
    </Link>
    {((revealDetails && category) || context || details || price || secondary) && <div className={styles.cardContext}>
      {revealDetails && category && <p className={styles.cardCategory}>{category}</p>}
      {context && <p>{context}</p>}
      {details && <p className={styles.cardDetails}>{details}</p>}
      {price && <p className={styles.cardPrice}>{price}</p>}
      {secondary}
    </div>}
  </article>
}
