'use client'
import { Suspense } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import type { Grid } from '@carbon/icons-react'
import { HeaderMenuItem, SideNavLink } from '@carbon/react'
import { collectionLinkIsActive } from '@/lib/publicNavigation'
import CatalogNavigationProgress from './CatalogNavigationProgress'

type Props = { item: {href: string; label: string; key: string}; mode: 'header' | 'mobile' | 'storefront'; onClose?: () => void; icon?: typeof Grid }
function Item({item, mode, onClose, icon, active = false}: Props & {active?: boolean}) {
  if (mode === 'header') return <HeaderMenuItem href={item.href} isCurrentPage={active}>{item.label}</HeaderMenuItem>
  if (mode === 'mobile') return <SideNavLink href={item.href} isActive={active} onClick={onClose} renderIcon={icon}>{item.label}</SideNavLink>
  return <Link href={item.href} aria-current={active ? 'page' : undefined}>{item.label}<CatalogNavigationProgress /></Link>
}
function ActiveItem(props: Props) {
  const pathname = usePathname(), query = useSearchParams()
  return <Item {...props} active={collectionLinkIsActive(pathname, query.toString(), props.item.href)} />
}
export default function CollectionNavLink(props: Props) {
  return <Suspense fallback={<Item {...props} />}><ActiveItem {...props} /></Suspense>
}
