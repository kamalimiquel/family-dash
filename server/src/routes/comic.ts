import { Router } from 'express'
import type { Db } from '../db.js'
import { getComic, getComicImage } from '../comic/index.js'

export function createComicRouter(db: Db): Router {
  const router = Router()

  router.get('/comic', async (req, res, next) => {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true'

    try {
      const snapshot = await getComic(db, { refresh })
      res.set('Cache-Control', 'no-store')
      res.json(snapshot)
    } catch (error) {
      next(error)
    }
  })

  /**
   * La imagen la sirve el panel, no el sitio de la viñeta: así el kiosco solo habla
   * con su servidor (nada de terceros en la pantalla de casa) y la caché del navegador
   * se rompe sola cuando cambia la viñeta, porque la URL de esta ruta lleva la huella
   * de la imagen original en el `?v=`.
   */
  router.get('/comic/image', async (req, res, next) => {
    try {
      const snapshot = await getComic(db)
      if (!snapshot.comic) {
        res.status(404).json({ error: snapshot.reason?.error ?? 'comic_unavailable' })
        return
      }

      const image = await getComicImage(snapshot.comic)
      if (!image) {
        res.status(404).json({ error: 'comic_image_unavailable' })
        return
      }

      res.set({
        'Content-Type': image.type,
        'Content-Length': String(image.body.byteLength),
        'Cache-Control': 'public, max-age=86400',
        ETag: `"${snapshot.comic.imageKey}"`,
      })
      res.send(image.body)
    } catch (error) {
      next(error)
    }
  })

  return router
}
