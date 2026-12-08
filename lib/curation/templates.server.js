import 'server-only'
import {cache} from 'react'
import {serviceClient} from '@/lib/offersAuth'
import {loadSpace} from './loadSpace.server'
import {editableTemplate,validComposition} from './template'

export const publishedTemplate=cache(async id=>{
  const db=serviceClient()
  const {data,error}=await db.from('curation_templates').select('id,name,composition,photo_data,updated_at').eq('id',id).eq('published',true).maybeSingle()
  if(error)throw error
  return data
})
export async function templateSpace(template) {
  if(!validComposition(template.composition))throw new Error('invalid_composition')
  const bundle=await loadSpace(serviceClient(),editableTemplate(template).saved)
  return {...bundle,isTemplate:true,templateId:template.id}
}
