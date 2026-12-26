/* Bifrost — édition sur place.
 * Chargé uniquement dans l'aperçu du brouillon (iframe de l'éditeur). Il rend les zones data-bf
 * modifiables et parle à l'éditeur parent par postMessage ; c'est le parent qui appelle l'API.
 */
(function () {
  'use strict'
  var page = (document.currentScript && document.currentScript.dataset.page) || 'index.html'
  var parent = window.parent
  if (parent === window) return

  function envoyer(msg) { msg.source = 'bifrost'; msg.page = page; parent.postMessage(msg, '*') }
  // mode dev (compte du développeur) : sélection de n'importe quel élément, réglé par l'éditeur parent
  var dev = false

  // ---------- styles ----------
  var css = document.createElement('style')
  css.textContent = [
    '[data-bf]:not([data-bf-element]), [data-bf][data-bf-element] { cursor: text; }',
    '.bf-survol { outline: 2px dashed #e07a4a !important; outline-offset: 3px; }',
    '.bf-edition { outline: 2px solid #e07a4a !important; outline-offset: 3px; background: rgba(224,122,74,.06); }',
    'img[data-bf], [data-bf-type="case"] { cursor: pointer !important; }',
    '[data-bf-type="case"] [data-bf] { cursor: text !important; }',
    '.bf-outils { position: absolute; z-index: 99999; display: flex; gap: 4px; padding: 4px; background: #1f2a24; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.3); font: 600 13px/1 system-ui, sans-serif; }',
    '.bf-outils button { all: unset; cursor: pointer; color: #fff; min-width: 30px; height: 30px; border-radius: 999px; display: grid; place-items: center; padding: 0 8px; }',
    '.bf-outils button:hover { background: #e07a4a; }',
    '.bf-outils .bf-danger:hover { background: #c0392b; }',
    // champ vidé : il garde une taille et une invitation, pour pouvoir le remplir à nouveau
    '[data-bf]:not(img):empty::before { content: "Cliquer pour écrire"; opacity: .45; font-style: italic; font-weight: 400; }',
    '.bf-edition:empty::before, .bf-edition :empty::before { content: none !important; }',
    '.bf-edition { min-width: 2em; min-height: 1em; }',
    '.bf-ajout { all: unset; position: absolute; z-index: 99998; cursor: pointer; background: #e07a4a; color: #fff; font: 600 13px/1 system-ui, sans-serif; padding: 9px 14px; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.25); }',
    '.bf-ajout:hover { background: #c9643a; }',
    '.bf-ajout-petit { width: 30px; height: 30px; padding: 0; display: grid; place-items: center; font-size: 18px; }',
    '.bf-barre { position: absolute; z-index: 100000; display: flex; align-items: center; gap: 2px; padding: 4px; background: #1f2a24; border-radius: 12px; box-shadow: 0 6px 20px rgba(0,0,0,.3); font: 600 13px/1 system-ui, sans-serif; color: #fff; }',
    '.bf-barre button { all: unset; cursor: pointer; color: #fff; min-width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; padding: 0 7px; }',
    '.bf-barre button:hover, .bf-barre button[aria-pressed="true"] { background: #e07a4a; }',
    '.bf-barre .bf-sep { width: 1px; height: 18px; background: rgba(255,255,255,.2); margin: 0 4px; }',
    '.bf-barre input { all: unset; background: #fff; color: #1f2a24; font: 400 13px/1.2 system-ui, sans-serif; padding: 6px 8px; border-radius: 8px; width: min(320px, 60vw); }',
    '.bf-barre label { padding: 0 6px; font-weight: 600; white-space: nowrap; }',
    '.bf-bulle { position: absolute; z-index: 99999; background: #1f2a24; color: #fff; font: 600 12px/1 system-ui, sans-serif; padding: 6px 10px; border-radius: 999px; pointer-events: none; white-space: nowrap; }',
  ].join('\n')
  document.head.appendChild(css)

  // ---------- repérage ----------
  function dansRiche(el) { var r = el.parentElement && el.parentElement.closest('[data-bf-type="riche"]'); return !!r }
  function listeDe(el) {
    var e = el.closest('[data-bf-element]')
    if (!e) return null
    var l = e.closest('[data-bf-liste]')
    if (!l || dansRiche(l)) return null
    var elements = Array.prototype.filter.call(l.querySelectorAll('[data-bf-element]'), function (x) { return x.closest('[data-bf-liste]') === l })
    return { nom: l.getAttribute('data-bf-liste'), index: elements.indexOf(e), element: e, liste: l, total: elements.length }
  }
  function typeDe(el) {
    var t = el.getAttribute('data-bf-type')
    if (t) return t
    if (el.tagName === 'IMG') return 'image'
    if (el.tagName === 'A') return 'lien'
    return 'texte'
  }
  function cibleTexte(el) {
    // un champ qui en contient d'autres (titre + résumé dans un <summary>) : on n'édite que son texte propre
    if (el.querySelector('[data-bf]')) {
      var propre = document.createElement('span')
      propre.className = 'bf-propre'
      Array.prototype.slice.call(el.childNodes).forEach(function (n) {
        if (n.nodeType === 3 && n.textContent.trim()) { if (!propre.parentNode) el.insertBefore(propre, n); propre.appendChild(n) }
      })
      if (!propre.parentNode) el.insertBefore(propre, el.firstChild)
      return propre
    }
    var enfants = el.children
    if (enfants.length === 1 && enfants[0].tagName === 'A' && el.textContent.trim() === enfants[0].textContent.trim()) return enfants[0]
    return el
  }
  // un texte avec une mise en forme (italique, gras…) : on garde ses balises
  var EN_LIGNE = ['EM', 'STRONG', 'B', 'I', 'U', 'S', 'BR', 'SPAN', 'SMALL', 'MARK', 'SUP', 'SUB']
  function misEnForme(el) {
    var d = el.querySelectorAll('*')
    if (!d.length) return false
    for (var i = 0; i < d.length; i++) if (EN_LIGNE.indexOf(d[i].tagName) < 0 || d[i].hasAttribute('data-bf')) return false
    return true
  }
  function champ(el) {
    var l = listeDe(el)
    // un champ dans un élément de liste appartient à cet élément ; sinon c'est un champ de page
    return { cle: el.getAttribute('data-bf'), type: typeDe(el), liste: l ? l.nom : null, index: l ? l.index : null }
  }

  // les blocs repliables sont ouverts pendant la modification, pour que tout leur contenu soit accessible
  Array.prototype.forEach.call(document.querySelectorAll('details'), function (d) { d.open = true })

  var champs = Array.prototype.filter.call(document.querySelectorAll('[data-bf]'), function (el) { return !dansRiche(el) })

  // ---------- bulle d'aide ----------
  var bulle = document.createElement('div')
  bulle.className = 'bf-bulle'
  bulle.hidden = true
  bulle.setAttribute('data-bf-overlay', '')
  document.body.appendChild(bulle)
  function montrerBulle(el, texte) {
    var r = el.getBoundingClientRect()
    bulle.textContent = texte
    bulle.hidden = false
    bulle.style.left = (window.scrollX + r.left) + 'px'
    bulle.style.top = (window.scrollY + Math.max(0, r.top - 30)) + 'px'
  }

  champs.forEach(function (el) {
    el.addEventListener('mouseenter', function () {
      if (dev || el.classList.contains('bf-edition')) return
      el.classList.add('bf-survol')
      var t = typeDe(el)
      montrerBulle(el, t === 'image' ? 'Cliquer pour changer la photo' : t === 'case' ? (el.querySelector('[data-bf]') ? 'Cliquer à côté du texte pour cocher ou décocher' : 'Cliquer pour cocher ou décocher') : 'Cliquer pour modifier')
    })
    el.addEventListener('mouseleave', function () { el.classList.remove('bf-survol'); bulle.hidden = true })
  })

  // ---------- barre de mise en forme (texte riche) et adresse des liens ----------
  // racine du site dans l'aperçu : l'adresse de la page moins son chemin
  var racine = location.href.split('#')[0].split('?')[0]
  if (racine.slice(-page.length) === page) racine = racine.slice(0, -page.length)
  /** Adresse montrée au client : une page du site s'écrit depuis la racine (« contact.html »). */
  function adresseAffichee(a) {
    var brut = a.getAttribute('href') || ''
    if (/^(https?:|mailto:|tel:|#)/i.test(brut) || !brut) return brut
    return a.href.indexOf(racine) === 0 ? a.href.slice(racine.length) : brut
  }
  var barre = document.createElement('div')
  barre.className = 'bf-barre'
  barre.hidden = true
  barre.setAttribute('data-bf-overlay', '')
  document.body.appendChild(barre)
  var plage = null // sélection gardée pendant qu'on tape une adresse
  function garderSelection() {
    var s = window.getSelection()
    if (s && s.rangeCount && enCours && enCours.contains(s.anchorNode)) plage = s.getRangeAt(0).cloneRange()
  }
  function rendreSelection() {
    if (!plage || !enCours) return false
    ;(enCours._bfCible || enCours).focus()
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(plage)
    return true
  }
  function placerBarre(el) {
    var r = el.getBoundingClientRect()
    barre.hidden = false
    var h = barre.offsetHeight
    var haut = r.top - h - 8 >= 0 ? r.top - h - 8 : r.bottom + 8
    barre.style.top = (window.scrollY + haut) + 'px'
    barre.style.left = (window.scrollX + Math.max(4, Math.min(r.left, window.innerWidth - barre.offsetWidth - 8))) + 'px'
  }
  function btnBarre(texte, titre, fn) {
    var b = document.createElement('button')
    b.type = 'button'; b.innerHTML = texte; b.title = titre; b.setAttribute('aria-label', titre)
    // le clic ne doit pas faire perdre la sélection dans le texte
    b.addEventListener('mousedown', function (e) { e.preventDefault() })
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn() })
    barre.appendChild(b)
    return b
  }
  function sep() { var x = document.createElement('span'); x.className = 'bf-sep'; barre.appendChild(x) }
  /** Taille du texte sélectionné : null = taille normale. */
  function taille(em) {
    var s = window.getSelection()
    if (!s || !s.rangeCount || s.isCollapsed || !enCours.contains(s.anchorNode)) { envoyer({ type: 'info', texte: 'Sélectionnez d’abord le texte à agrandir ou réduire.' }); return }
    document.execCommand('styleWithCSS', false, false)
    document.execCommand('fontSize', false, '7')
    Array.prototype.forEach.call(enCours.querySelectorAll('font[size="7"]'), function (f) {
      // une taille remplace les tailles déjà posées dedans
      Array.prototype.forEach.call(f.querySelectorAll('span[style]'), function (x) { x.style.fontSize = ''; if (!x.getAttribute('style')) x.replaceWith.apply(x, Array.prototype.slice.call(x.childNodes)) })
      var n
      if (em) { n = document.createElement('span'); n.style.fontSize = em; while (f.firstChild) n.appendChild(f.firstChild); f.replaceWith(n) }
      else f.replaceWith.apply(f, Array.prototype.slice.call(f.childNodes))
    })
  }
  function demanderAdresse(valeur, valider) {
    barre.innerHTML = ''
    var l = document.createElement('label'); l.textContent = 'Lien'; barre.appendChild(l)
    var i = document.createElement('input')
    i.type = 'text'; i.value = valeur || ''; i.placeholder = 'https://… ou contact.html'
    i.setAttribute('aria-label', 'Adresse du lien')
    barre.appendChild(i)
    i.addEventListener('keydown', function (e) {
      e.stopPropagation()
      if (e.key === 'Enter') { e.preventDefault(); valider(i.value.trim()) }
      else if (e.key === 'Escape') { e.preventDefault(); valider(null) }
    })
    btnBarre('OK', 'Valider le lien', function () { valider(i.value.trim()) })
    return i
  }
  function barreRiche() {
    barre.innerHTML = ''
    btnBarre('<b>G</b>', 'Gras (Ctrl+B)', function () { document.execCommand('bold') })
    btnBarre('<i>I</i>', 'Italique (Ctrl+I)', function () { document.execCommand('italic') })
    sep()
    btnBarre('<small>A−</small>', 'Texte plus petit', function () { taille('0.85em') })
    btnBarre('A', 'Taille normale', function () { taille(null) })
    btnBarre('A+', 'Texte plus grand', function () { taille('1.25em') })
    btnBarre('<span style="font-size:15px">A++</span>', 'Texte beaucoup plus grand', function () { taille('1.6em') })
    sep()
    btnBarre('🔗 Lien', 'Mettre un lien sur le texte sélectionné', function () {
      var s = window.getSelection()
      if (!s || !s.rangeCount || s.isCollapsed || !enCours.contains(s.anchorNode)) { envoyer({ type: 'info', texte: 'Sélectionnez d’abord le texte qui servira de lien.' }); return }
      garderSelection()
      var a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('a')
      var champ = demanderAdresse(a ? a.getAttribute('href') : '', function (v) {
        if (rendreSelection() && v) document.execCommand('createLink', false, v)
        barreRiche(); if (enCours) placerBarre(enCours)
      })
      placerBarre(enCours); champ.focus()
    })
    btnBarre('Retirer le lien', 'Enlever le lien du texte sélectionné', function () { document.execCommand('unlink') })
  }
  function barreLien(a) {
    var i = demanderAdresse(adresseAffichee(a), function (v) {
      if (v !== null) a._bfHref = v
      if (enCours) terminer(enCours)
    })
    i.addEventListener('input', function () { a._bfHref = i.value.trim() })
  }

  // ---------- textes ----------
  var enCours = null
  /** Champ de saisie de la page (textarea, input texte/nombre/curseur…) : on modifie sa valeur, pas son contenu. */
  function saisie(el) {
    return el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|file|hidden|submit|button|image|reset)$/i.test(el.type))
  }
  function commencer(el) {
    if (enCours === el) return
    if (enCours) terminer(enCours)
    if (saisie(el)) {
      el.classList.remove('bf-survol')
      el.classList.add('bf-edition')
      bulle.hidden = true
      el._bfAvant = el.value
      enCours = el
      el.focus()
      return
    }
    var t = typeDe(el)
    var forme = t === 'texte' && misEnForme(el)
    var cible = t === 'riche' || forme ? el : cibleTexte(el)
    el.classList.remove('bf-survol')
    el.classList.add('bf-edition')
    bulle.hidden = true
    cible.setAttribute('contenteditable', t === 'riche' || forme ? 'true' : 'plaintext-only')
    if (cible.contentEditable !== 'plaintext-only' && t !== 'riche') cible.setAttribute('contenteditable', 'true')
    el._bfCible = cible
    el._bfForme = forme
    el._bfAvant = t === 'riche' || forme ? el.innerHTML : cible.textContent
    cible.focus()
    enCours = el
    // lien : l'adresse se change dans la barre ; texte riche : gras, taille, liens
    var a = el.tagName === 'A' ? el : cible.tagName === 'A' ? cible : null
    el._bfLien = t !== 'riche' && a ? a : null
    if (el._bfLien) { a._bfHref = undefined; barreLien(a); placerBarre(el) }
    else if (t === 'riche') { barreRiche(); placerBarre(el) }
  }
  function terminer(el) {
    if (saisie(el)) {
      el.classList.remove('bf-edition')
      enCours = null
      if (el.value === el._bfAvant) return
      var cs = champ(el)
      cs.type = 'champ'
      cs.valeur = el.value
      envoyer(cs)
      return
    }
    var t = typeDe(el)
    var cible = el._bfCible || el
    cible.removeAttribute('contenteditable')
    el.classList.remove('bf-edition')
    enCours = null
    barre.hidden = true
    plage = null
    var a = el._bfLien
    var href = a && a._bfHref !== undefined && a._bfHref !== adresseAffichee(a) && a._bfHref ? a._bfHref : undefined
    el._bfLien = null
    if (href !== undefined) a.setAttribute('href', /^(https?:|mailto:|tel:|#)/i.test(href) ? href : racine + href)
    var html = t === 'riche' || el._bfForme
    var valeur = t === 'riche' ? el.innerHTML : el._bfForme ? el.innerHTML.replace(/\s+/g, ' ').trim() : cible.textContent.replace(/\s+/g, ' ').trim()
    if (cible.className === 'bf-propre') cible.replaceWith(document.createTextNode(cible.textContent))
    if (href === undefined && valeur === (html ? (t === 'riche' ? el._bfAvant : el._bfAvant.replace(/\s+/g, ' ').trim()) : (el._bfAvant || '').replace(/\s+/g, ' ').trim())) return
    var c = champ(el)
    c.type = 'champ'
    c.valeur = valeur
    if (href !== undefined) c.href = href
    envoyer(c)
  }

  /** Case à cocher : un clic pose ou retire sa classe (data-bf-classe, « coche » par défaut). */
  function classeCase(el) { var c = (el.getAttribute('data-bf-classe') || '').trim(); return /^[A-Za-z_][\w-]{0,60}$/.test(c) ? c : 'coche' }
  function basculer(el) {
    if (enCours) terminer(enCours)
    var coche = el.classList.toggle(classeCase(el))
    var c = champ(el)
    c.type = 'champ'
    c.valeur = coche ? '1' : '0'
    envoyer(c)
  }

  /** Photo flaggée cachée sous d'autres éléments (photo de fond d'un bandeau) au point (x, y). */
  function imageDessous(x, y) {
    var tous = document.elementsFromPoint ? document.elementsFromPoint(x, y) : []
    for (var i = 0; i < tous.length; i++) {
      var el = tous[i]
      if (el.tagName === 'IMG' && el.hasAttribute('data-bf') && !dansRiche(el)) return el
    }
    return null
  }
  var INTERACTIF = 'a, button, input, textarea, select, label, summary, [data-bf], [data-bf-element], [data-bf-overlay]'

  document.addEventListener('click', function (e) {
    if (dev) { devClic(e); return }
    if (barre.contains(e.target)) return
    var el = e.target.closest && e.target.closest('[data-bf]')
    while (el && dansRiche(el)) el = el.parentElement.closest('[data-bf]')
    if (el) {
      e.preventDefault()
      e.stopPropagation()
      if (typeDe(el) === 'image') { var c = champ(el); c.type = 'image'; envoyer(c); return }
      if (typeDe(el) === 'case') { basculer(el); return }
      commencer(el)
      return
    }
    if (enCours && !enCours.contains(e.target)) terminer(enCours)
    // un clic à côté des textes d'un bandeau change sa photo de fond
    if (!e.target.closest(INTERACTIF)) {
      var fond = imageDessous(e.clientX, e.clientY)
      if (fond) { e.preventDefault(); e.stopPropagation(); var cf = champ(fond); cf.type = 'image'; envoyer(cf); return }
    }
    // liens : on reste dans l'aperçu pour les pages du site, on bloque les autres
    var a = e.target.closest && e.target.closest('a[href]')
    if (a) {
      var href = a.getAttribute('href')
      if (/^(https?:|mailto:|tel:)/i.test(href)) { e.preventDefault(); envoyer({ type: 'info', texte: 'Les liens externes sont désactivés pendant la modification.' }) }
    }
    // les boutons « Envoyer » des formulaires ne doivent rien envoyer pendant l'édition
    if (e.target.closest && e.target.closest('form button, form [type=submit]')) {
      e.preventDefault()
      if (e.target.closest('form[data-bf-formulaire]')) envoyer({ type: 'info', texte: 'Le formulaire marche sur le site en ligne. Les messages arrivent dans 📨 Messages.' })
    }
  }, true)

  // aucun formulaire ne part pendant l'édition (touche Entrée dans un champ, par exemple)
  document.addEventListener('submit', function (e) { e.preventDefault() }, true)

  document.addEventListener('keydown', function (e) {
    if (dev) { devTouche(e); return }
    if (!enCours) return
    if (saisie(enCours)) {
      if (e.key === 'Escape') { enCours.value = enCours._bfAvant; terminer(enCours) }
      else if (e.key === 'Enter' && enCours.tagName !== 'TEXTAREA') { e.preventDefault(); terminer(enCours) }
      return
    }
    if (e.key === 'Escape') { var c = enCours._bfCible || enCours; if (typeDe(enCours) === 'riche' || enCours._bfForme) enCours.innerHTML = enCours._bfAvant; else c.textContent = enCours._bfAvant; terminer(enCours) }
    else if (e.key === 'Enter' && typeDe(enCours) !== 'riche') { e.preventDefault(); terminer(enCours) }
  })
  document.addEventListener('focusout', function (e) {
    if (enCours && (e.target === enCours || e.target === enCours._bfCible || barre.contains(e.target))) setTimeout(function () { if (enCours && !enCours.contains(document.activeElement) && !barre.contains(document.activeElement)) terminer(enCours) }, 0)
  })
  // collage : texte brut seulement dans les champs simples
  document.addEventListener('paste', function (e) {
    if (!enCours || typeDe(enCours) === 'riche' || saisie(enCours)) return
    e.preventDefault()
    var t = (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s+/g, ' ')
    document.execCommand('insertText', false, t)
  })

  // ---------- éléments de liste ----------
  var outils = document.createElement('div')
  outils.className = 'bf-outils'
  outils.hidden = true
  outils.setAttribute('data-bf-overlay', '')
  document.body.appendChild(outils)
  var actif = null
  function bouton(texte, titre, fn, danger) {
    var b = document.createElement('button')
    b.type = 'button'; b.textContent = texte; b.title = titre; b.setAttribute('aria-label', titre)
    if (danger) b.className = 'bf-danger'
    b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn() })
    outils.appendChild(b)
  }
  function montrerOutils(info) {
    actif = info
    outils.innerHTML = ''
    var op = function (nom, extra) { return function () { var m = { type: 'liste', nom: info.nom, index: info.index, op: nom }; for (var k in extra) m[k] = extra[k]; envoyer(m) } }
    if (info.index > 0) bouton('↑', 'Monter', op('deplacer', { vers: info.index - 1 }))
    if (info.index < info.total - 1) bouton('↓', 'Descendre', op('deplacer', { vers: info.index + 1 }))
    bouton('⧉', 'Dupliquer', op('dupliquer'))
    var lien = info.element.querySelector('a[href]')
    if (lien && !/^(https?:|mailto:|tel:)/i.test(lien.getAttribute('href'))) bouton('Ouvrir', 'Ouvrir la page', function () { window.location.href = lien.href })
    bouton('✕', 'Supprimer', function () { envoyer({ type: 'liste', nom: info.nom, index: info.index, op: 'supprimer', demanderConfirmation: true }) }, true)
    var r = info.element.getBoundingClientRect()
    outils.hidden = false
    var largeur = outils.offsetWidth
    var hauteur = outils.offsetHeight
    // à cheval sur le bord haut de l'élément (ou le bord bas s'il touche le haut de l'écran) :
    // elle cache peu de texte, et la souris l'atteint sans passer sur l'élément voisin
    var chevauche = Math.min(10, Math.round(hauteur / 3))
    outils.style.left = (window.scrollX + Math.max(4, Math.min(r.right - largeur - 6, window.innerWidth - largeur - 8))) + 'px'
    outils.style.top = (window.scrollY + (r.top - hauteur + chevauche >= 0 ? r.top - hauteur + chevauche : r.bottom - chevauche)) + 'px'
  }

  // liste vidée (calendrier sans épreuve…) : un bouton pour en recréer une depuis son modèle
  var ajouts = []
  function placerAjouts() {
    ajouts.forEach(function (b) { b.remove() })
    ajouts = []
    if (dev) return
    // « + Ajouter » sur une liste vide (refaite depuis son gabarit), « + » en bas à droite des autres (copie du dernier élément)
    Array.prototype.forEach.call(document.querySelectorAll('[data-bf-liste]'), function (l) {
      if (dansRiche(l) || l.hasAttribute('data-bf-limite') || l.hasAttribute('data-bf-fil')) return
      var vide = !Array.prototype.some.call(l.querySelectorAll('[data-bf-element]'), function (x) { return x.closest('[data-bf-liste]') === l })
      if (vide && !l.hasAttribute('data-bf-gabarit')) return
      var r = l.getBoundingClientRect()
      if (!vide && !r.width && !r.height) return // liste cachée
      var b = document.createElement('button')
      b.type = 'button'; b.className = vide ? 'bf-ajout' : 'bf-ajout bf-ajout-petit'
      b.textContent = vide ? '+ Ajouter' : '+'
      b.title = 'Ajouter un élément à la fin de la liste'
      b.setAttribute('data-bf-overlay', '')
      b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); envoyer({ type: 'liste', nom: l.getAttribute('data-bf-liste'), op: 'ajouter', index: 0 }) })
      document.body.appendChild(b)
      if (vide) {
        b.style.left = (window.scrollX + r.left) + 'px'
        b.style.top = (window.scrollY + r.top) + 'px'
      } else {
        b.style.left = (window.scrollX + r.right - b.offsetWidth / 2) + 'px'
        b.style.top = (window.scrollY + r.bottom - b.offsetHeight / 2) + 'px'
      }
      ajouts.push(b)
    })
  }
  placerAjouts()
  window.addEventListener('load', placerAjouts)
  window.addEventListener('resize', placerAjouts)

  var fondSurvole = null
  function survolFond(e) {
    var img = e.target.closest && !e.target.closest(INTERACTIF) ? imageDessous(e.clientX, e.clientY) : null
    if (img === fondSurvole) return
    if (fondSurvole) { fondSurvole.classList.remove('bf-survol'); bulle.hidden = true }
    fondSurvole = img
    if (img) {
      img.classList.add('bf-survol')
      bulle.textContent = 'Cliquer pour changer la photo de fond'
      bulle.hidden = false
      bulle.style.left = (window.scrollX + e.clientX + 12) + 'px'
      bulle.style.top = (window.scrollY + e.clientY + 12) + 'px'
    }
  }
  // la barre ne saute pas tout de suite sur un autre élément : le temps d'aller jusqu'à elle
  var bascule = null
  outils.addEventListener('mouseenter', function () { clearTimeout(bascule) })
  document.addEventListener('mouseover', function (e) {
    if (dev) { devSurvol(e); return }
    survolFond(e)
    if (outils.contains(e.target)) { clearTimeout(bascule); return }
    var el = e.target.closest && e.target.closest('[data-bf-element]')
    if (!el) return
    var info = listeDe(el)
    clearTimeout(bascule)
    if (!info || (actif && actif.element === info.element)) return
    if (!actif || outils.hidden) montrerOutils(info)
    else bascule = setTimeout(function () { montrerOutils(info) }, 300)
  })

  // ---------- mode dev ----------
  // Le dev sélectionne n'importe quel élément ; l'éditeur parent affiche le panneau « Élément »
  // et appelle l'API. Un élément est désigné par son chemin depuis <body> (indice parmi les enfants).
  var cssDev = document.createElement('style')
  cssDev.textContent = [
    '.bf-dev-survol { outline: 1px dashed rgba(139,92,246,.9) !important; outline-offset: 1px; cursor: default !important; }',
    '.bf-dev-choisi { outline: 2px solid #8b5cf6 !important; outline-offset: 2px; }',
    '.bf-dev-flag { box-shadow: inset 0 0 0 1px rgba(224,122,74,.55) !important; }',
    '.bf-dev-etiquette { position: absolute; z-index: 99999; pointer-events: none; background: #8b5cf6; color: #fff; font: 600 11px/1 ui-monospace, Consolas, monospace; padding: 4px 7px; border-radius: 6px; white-space: nowrap; max-width: 90vw; overflow: hidden; text-overflow: ellipsis; }',
    '.bf-dev-edition { outline: 2px solid #e07a4a !important; cursor: text !important; }',
  ].join('\n')
  var etiquette = document.createElement('div')
  etiquette.className = 'bf-dev-etiquette'
  etiquette.hidden = true
  etiquette.setAttribute('data-bf-overlay', '')
  document.body.appendChild(etiquette)
  var choisi = null
  var survole = null
  var devEdition = null

  function estOverlay(el) { return !el || el.nodeType !== 1 || el.hasAttribute('data-bf-overlay') || el.tagName === 'SCRIPT' && el.src && /\/editeur\/overlay\.js/.test(el.src) }
  function selectionnable(el) {
    if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement) return null
    while (el && el !== document.body && !document.body.contains(el)) el = el.parentElement
    if (!el || el === document.body) return null
    for (var x = el; x && x !== document.body; x = x.parentElement) if (estOverlay(x)) return null
    // la pastille provisoire de l'édition client ne compte pas
    if (el.classList.contains('bf-propre')) el = el.parentElement
    return el
  }
  function cheminDe(el) {
    var chemin = [], balises = []
    for (var x = el; x && x !== document.body; x = x.parentElement) {
      chemin.unshift(Array.prototype.indexOf.call(x.parentElement.children, x))
      balises.unshift(x.tagName.toLowerCase())
    }
    return { chemin: chemin, balises: balises }
  }
  function depuisChemin(chemin) {
    var el = document.body
    for (var i = 0; i < chemin.length; i++) { el = el && el.children[chemin[i]]; if (!el) return null }
    return el === document.body ? null : el
  }
  function libelle(el) {
    var t = el.tagName.toLowerCase()
    if (el.id) t += '#' + el.id
    else if (typeof el.className === 'string' && el.className.trim()) t += '.' + el.className.trim().split(/\s+/).filter(function (c) { return !/^bf-/.test(c) })[0]
    return t.replace(/\.$/, '').replace(/\.undefined$/, '')
  }
  function flagsDe(el) {
    var f = {}
    ;['data-bf', 'data-bf-type', 'data-bf-liste', 'data-bf-limite', 'data-bf-page', 'data-bf-formulaire'].forEach(function (a) { if (el.hasAttribute(a)) f[a] = el.getAttribute(a) })
    if (el.hasAttribute('data-bf-element')) f['data-bf-element'] = true
    return f
  }
  function nomPage() { var n = page.replace(/\.html$/, '').split('/').pop(); return n === 'index' ? 'accueil' : n.replace(/[^\w-]/g, '') || 'page' }
  function nomBalise(el) {
    var t = el.tagName.toLowerCase()
    if (/^h[1-6]$/.test(t)) return 'titre'
    return ({ p: 'texte', img: 'photo', a: 'lien', li: 'element', time: 'date', figcaption: 'legende', blockquote: 'citation', button: 'bouton', span: 'texte', small: 'note', strong: 'texte', address: 'adresse' })[t] || t
  }
  function slug(t) {
    return (t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
      .split(' ').filter(function (m) { return m.length > 2 && !/^(une|des|les|pour|avec|dans|nos|notre|votre|vos|aux|sur|par|qui|que|est|son|ses|leur|leurs|chez|entre|tout|tous)$/.test(m) }).slice(0, 2).join('-')
  }
  /** Préfixe d'une clé hors liste : l'id de la zone, sinon les premiers mots de son titre, sinon le nom de la page. */
  function prefixeDe(el) {
    var zone = el.parentElement && el.parentElement.closest('section, article, header, footer, nav, aside, [id]')
    while (zone && zone !== document.body && (zone.tagName === 'MAIN' || /^(contenu|content|main|page)$/i.test(zone.id || ''))) zone = zone.parentElement.closest('section, article, header, footer, nav, aside, [id]')
    if (!zone || zone === document.body) return nomPage()
    if (zone.id) return zone.id.replace(/[^\w-]/g, '')
    if (/^(HEADER|FOOTER|NAV)$/.test(zone.tagName)) return ({ HEADER: 'entete', FOOTER: 'pied', NAV: 'menu' })[zone.tagName]
    var titre = zone.querySelector('h1, h2, h3')
    return slug(titre && titre !== el ? titre.textContent : titre ? titre.textContent : '') || nomPage()
  }
  /** Clé proposée : « section.titre » hors liste, « titre » dans un élément de liste ; unique dans sa portée. */
  function suggestion(el) {
    var element = el.parentElement && el.parentElement.closest('[data-bf-element]')
    var base = nomBalise(el)
    var cle = base
    if (!element) cle = prefixeDe(el) + '.' + base
    var portee = element || document
    var prises = {}
    Array.prototype.forEach.call(portee.querySelectorAll('[data-bf]'), function (x) {
      if (x === el) return
      if (!element && x.closest('[data-bf-element]')) return
      prises[x.getAttribute('data-bf')] = true
    })
    var c = cle, n = 2
    while (prises[c]) c = cle + '-' + (n++)
    var type = el.tagName === 'IMG' ? 'image' : el.tagName === 'A' ? 'lien' : el.querySelector('p, br, strong, em, ul, ol, b, i') ? 'riche' : 'texte'
    return { cle: c, type: type }
  }
  function infos(el) {
    var c = cheminDe(el)
    var fil = []
    for (var x = el; x && x !== document.body; x = x.parentElement) fil.unshift(libelle(x))
    var liste = el.closest('[data-bf-liste]')
    var element = el.parentElement && el.parentElement.closest('[data-bf-element]')
    var attributs = {}
    ;['alt', 'href', 'title', 'src'].forEach(function (a) { if (el.hasAttribute(a)) attributs[a] = el.getAttribute(a) })
    // classes du site seulement (pas celles que le mode dev ajoute pour l'affichage)
    attributs['class'] = Array.prototype.filter.call(el.classList, function (c) { return !/^bf-(dev-|survol|edition)/.test(c) }).join(' ')
    var feuille = !el.children.length
    return {
      type: 'selection',
      chemin: c.chemin, balises: c.balises, fil: fil,
      balise: el.tagName.toLowerCase(),
      feuille: feuille && !/^(img|input|br|hr|iframe|video|svg)$/i.test(el.tagName),
      texte: feuille ? (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 5000) : '',
      flags: flagsDe(el),
      attributs: attributs,
      contexte: {
        liste: liste && liste !== el ? liste.getAttribute('data-bf-liste') : null,
        dansElement: !!element,
        dansRiche: !!(el.parentElement && el.parentElement.closest('[data-bf-type="riche"]')),
      },
      suggestion: suggestion(el),
      peutMonter: !!el.previousElementSibling,
      peutDescendre: !!(el.nextElementSibling && !estOverlay(el.nextElementSibling) && el.nextElementSibling.tagName !== 'SCRIPT'),
    }
  }
  function placerEtiquette(el) {
    var r = el.getBoundingClientRect()
    var f = el.getAttribute('data-bf') || el.getAttribute('data-bf-liste')
    etiquette.textContent = libelle(el) + (f ? '  ·  ' + f : '')
    etiquette.hidden = false
    etiquette.style.left = (window.scrollX + Math.max(2, r.left)) + 'px'
    etiquette.style.top = (window.scrollY + (r.top > 24 ? r.top - 22 : r.bottom + 4)) + 'px'
  }
  function choisir(el, defiler) {
    if (choisi) { choisi.classList.remove('bf-dev-choisi'); choisi.removeAttribute('draggable') }
    choisi = el
    el.classList.add('bf-dev-choisi')
    el.setAttribute('draggable', 'true')
    if (defiler) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    placerEtiquette(el)
    envoyer(infos(el))
  }
  function deselectionner() {
    if (choisi) { choisi.classList.remove('bf-dev-choisi'); choisi.removeAttribute('draggable') }
    choisi = null
    etiquette.hidden = true
    envoyer({ type: 'selection', chemin: null })
  }
  function devSurvol(e) {
    var el = selectionnable(e.target)
    if (el === survole) return
    if (survole) survole.classList.remove('bf-dev-survol')
    survole = el
    if (el && el !== choisi) el.classList.add('bf-dev-survol')
  }
  function devClic(e) {
    if (devEdition && devEdition.contains(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    if (devEdition) finirEditionDev(true)
    var el = selectionnable(e.target)
    if (el) choisir(el); else deselectionner()
  }
  function commencerEditionDev(el) {
    if (!el || el.children.length || /^(IMG|INPUT|BR|HR|IFRAME|VIDEO)$/.test(el.tagName)) return
    devEdition = el
    el._bfAvant = el.textContent
    el.classList.add('bf-dev-edition')
    el.setAttribute('contenteditable', 'plaintext-only')
    if (el.contentEditable !== 'plaintext-only') el.setAttribute('contenteditable', 'true')
    el.focus()
  }
  function finirEditionDev(garder) {
    var el = devEdition
    if (!el) return
    devEdition = null
    el.removeAttribute('contenteditable')
    el.classList.remove('bf-dev-edition')
    var v = (el.textContent || '').replace(/\s+/g, ' ').trim()
    if (!garder) { el.textContent = el._bfAvant; return }
    if (v === (el._bfAvant || '').replace(/\s+/g, ' ').trim()) return
    var c = cheminDe(el)
    envoyer({ type: 'dev', chemin: c.chemin, balises: c.balises, operation: { op: 'texte', valeur: v } })
  }
  function devTouche(e) {
    if (devEdition) {
      if (e.key === 'Escape') { e.preventDefault(); finirEditionDev(false) }
      else if (e.key === 'Enter') { e.preventDefault(); finirEditionDev(true) }
      return
    }
    if (!choisi) return
    if (e.key === 'Escape') {
      e.preventDefault()
      var p = choisi.parentElement
      if (p && p !== document.body) choisir(p); else deselectionner()
    } else if (e.key === 'Enter') { e.preventDefault(); commencerEditionDev(choisi) }
    else if (e.key === 'Delete') { e.preventDefault(); var c = cheminDe(choisi); envoyer({ type: 'dev', chemin: c.chemin, balises: c.balises, operation: { op: 'supprimer' }, demanderConfirmation: true }) }
  }
  document.addEventListener('dblclick', function (e) {
    if (!dev) return
    e.preventDefault()
    var el = selectionnable(e.target)
    if (el) { choisir(el); commencerEditionDev(el) }
  }, true)
  document.addEventListener('focusout', function (e) {
    if (dev && devEdition && e.target === devEdition) setTimeout(function () { if (devEdition && document.activeElement !== devEdition) finirEditionDev(true) }, 0)
  })

  /** Tous les flags de la page, avec les problèmes repérés, pour la vue « Flags de la page ». */
  function inventaire() {
    var res = [], alertes = []
    var vus = {}
    Array.prototype.forEach.call(document.querySelectorAll('[data-bf], [data-bf-liste], [data-bf-element], [data-bf-page], [data-bf-formulaire]'), function (el) {
      if (!selectionnable(el)) return
      var c = cheminDe(el)
      var f = flagsDe(el)
      var dansRiche = !!(el.parentElement && el.parentElement.closest('[data-bf-type="riche"]'))
      var element = el.parentElement && el.parentElement.closest('[data-bf-element]')
      res.push({ chemin: c.chemin, balise: el.tagName.toLowerCase(), flags: f, profondeur: c.chemin.length, ignore: dansRiche })
      var probleme = function (texte) { alertes.push({ chemin: c.chemin, texte: texte }) }
      if (dansRiche) probleme('« ' + (f['data-bf'] || f['data-bf-liste']) + ' » est dans un texte riche : il est ignoré.')
      if (f['data-bf-element'] && !el.closest('[data-bf-liste]')) probleme('Élément de liste en dehors de toute liste.')
      if (f['data-bf-liste'] && !Array.prototype.some.call(el.querySelectorAll('[data-bf-element]'), function (x) { return x.parentElement.closest('[data-bf-liste]') === el })) probleme('La liste « ' + f['data-bf-liste'] + ' » n’a aucun élément (data-bf-element).')
      if (f['data-bf'] !== undefined) {
        if (!f['data-bf']) probleme('Flag sans nom.')
        else if (!element && !dansRiche) {
          var v = el.tagName === 'IMG' ? el.getAttribute('src') : (el.textContent || '').replace(/\s+/g, ' ').trim()
          if (vus[f['data-bf']] !== undefined && vus[f['data-bf']] !== v) probleme('« ' + f['data-bf'] + ' » apparaît plusieurs fois avec des contenus différents : modifier l’un écrasera les autres.')
          vus[f['data-bf']] = v
        }
        if (el.tagName === 'IMG' && !el.hasAttribute('alt')) probleme('Image « ' + f['data-bf'] + ' » sans texte alternatif (alt).')
      }
    })
    Array.prototype.forEach.call(document.querySelectorAll('img:not([alt])'), function (el) {
      if (!selectionnable(el) || el.hasAttribute('data-bf')) return
      alertes.push({ chemin: cheminDe(el).chemin, texte: 'Image sans attribut alt.' })
    })
    envoyer({ type: 'flags-page', flags: res, alertes: alertes })
  }

  function basculerDev(actif) {
    if (actif === dev) { if (dev) inventaire(); return }
    dev = actif
    if (enCours) terminer(enCours)
    outils.hidden = true
    bulle.hidden = true
    placerAjouts()
    if (dev) {
      document.head.appendChild(cssDev)
      Array.prototype.forEach.call(document.querySelectorAll('[data-bf], [data-bf-liste]'), function (el) { el.classList.add('bf-dev-flag') })
      inventaire()
    } else {
      if (cssDev.parentNode) cssDev.parentNode.removeChild(cssDev)
      Array.prototype.forEach.call(document.querySelectorAll('.bf-dev-flag, .bf-dev-survol, .bf-dev-choisi'), function (el) { el.classList.remove('bf-dev-flag', 'bf-dev-survol', 'bf-dev-choisi') })
      if (devEdition) finirEditionDev(false)
      if (choisi) choisi.removeAttribute('draggable')
      choisi = null
      etiquette.hidden = true
    }
  }
  window.addEventListener('scroll', function () { if (dev && choisi) placerEtiquette(choisi) }, { passive: true })

  // ---------- mode dev : glisser-déposer ----------
  // Deux usages : glisser une section de la bibliothèque (depuis le panneau de l'éditeur parent)
  // et déplacer l'élément sélectionné (il devient « draggable » tant qu'il est sélectionné).
  var repere = document.createElement('div')
  repere.setAttribute('data-bf-overlay', '')
  repere.hidden = true
  repere.style.cssText = 'position:absolute;z-index:99998;pointer-events:none;background:#8b5cf6;border-radius:3px;box-shadow:0 0 0 3px rgba(139,92,246,.25)'
  document.body.appendChild(repere)
  var blocGlisse = null   // identifiant du bloc glissé depuis le panneau
  var source = null       // élément de la page en cours de déplacement
  var depot = null        // { el, position }

  function conteneurSections() { return document.querySelector('main') || document.body }
  /** Élément « section » sous le pointeur : l'enfant du conteneur principal qui contient el. */
  function sectionDe(el, conteneur) {
    while (el && el.parentElement !== conteneur) { el = el.parentElement; if (!el || el === document.body) return null }
    return el && !estOverlay(el) && el.tagName !== 'SCRIPT' ? el : null
  }
  function horizontal(el) {
    var p = el.parentElement
    if (!p) return false
    var s = getComputedStyle(p)
    return (s.display.indexOf('flex') >= 0 && s.flexDirection.indexOf('row') === 0) || (s.display.indexOf('grid') >= 0 && el.getBoundingClientRect().width < p.getBoundingClientRect().width * 0.8)
  }
  function calculerDepot(e) {
    var sous = selectionnable(document.elementFromPoint(e.clientX, e.clientY))
    var conteneur = conteneurSections()
    var cible = null
    if (blocGlisse || (source && source.parentElement === conteneur)) {
      // au-dessus d'un en-tête fixe ou d'un pied de page hors du conteneur : pas de dépôt
      if (!sous || (sous !== conteneur && !conteneur.contains(sous))) return null
      cible = sectionDe(sous, conteneur)
      if (!cible) {
        // pointeur dans le conteneur mais entre les sections (page vide, marges) : à la fin
        var enfants = Array.prototype.filter.call(conteneur.children, function (x) { return !estOverlay(x) && x.tagName !== 'SCRIPT' })
        if (!enfants.length) return { el: conteneur, position: 'dedans' }
        cible = enfants[enfants.length - 1]
        return cible === source ? null : { el: cible, position: 'apres' }
      }
    } else if (source) {
      // un élément plus petit se déplace parmi ses frères (cartes d'une grille, paragraphes…)
      for (var x = sous; x && x !== document.body; x = x.parentElement) if (x.parentElement === source.parentElement) { cible = x; break }
    }
    if (!cible || cible === source || (source && source.contains(cible))) return null
    var r = cible.getBoundingClientRect()
    var avant = horizontal(cible) ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2
    return { el: cible, position: avant ? 'avant' : 'apres' }
  }
  function montrerRepere(d) {
    if (!d) { repere.hidden = true; return }
    var r = d.el.getBoundingClientRect()
    var h = d.position !== 'dedans' && horizontal(d.el)
    repere.hidden = false
    if (d.position === 'dedans') {
      repere.style.left = (window.scrollX + r.left) + 'px'; repere.style.width = r.width + 'px'
      repere.style.top = (window.scrollY + r.bottom - 4) + 'px'; repere.style.height = '4px'
    } else if (h) {
      repere.style.left = (window.scrollX + (d.position === 'avant' ? r.left : r.right) - 2) + 'px'; repere.style.width = '4px'
      repere.style.top = (window.scrollY + r.top) + 'px'; repere.style.height = r.height + 'px'
    } else {
      repere.style.left = (window.scrollX + r.left) + 'px'; repere.style.width = r.width + 'px'
      repere.style.top = (window.scrollY + (d.position === 'avant' ? r.top : r.bottom) - 2) + 'px'; repere.style.height = '4px'
    }
  }
  function finGlisser() { blocGlisse = null; source = null; depot = null; repere.hidden = true }

  document.addEventListener('dragstart', function (e) {
    if (!dev || !choisi || e.target !== choisi) return
    source = choisi
    try { e.dataTransfer.setData('text/plain', 'bifrost'); e.dataTransfer.effectAllowed = 'move' } catch (x) {}
  })
  document.addEventListener('dragover', function (e) {
    if (!dev || (!blocGlisse && !source)) return
    e.preventDefault()
    try { e.dataTransfer.dropEffect = blocGlisse ? 'copy' : 'move' } catch (x) {}
    depot = calculerDepot(e)
    montrerRepere(depot)
  })
  document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) repere.hidden = true })
  document.addEventListener('drop', function (e) {
    if (!dev || (!blocGlisse && !source)) return
    e.preventDefault()
    var d = depot || calculerDepot(e)
    if (d) {
      var c = cheminDe(d.el)
      if (blocGlisse) envoyer({ type: 'inserer-bloc', bloc: blocGlisse, chemin: d.el === document.body ? null : c.chemin, balises: d.el === document.body ? null : c.balises, position: d.position })
      else {
        var s = cheminDe(source)
        envoyer({ type: 'dev', chemin: s.chemin, balises: s.balises, operation: { op: 'deplacer-vers', vers: c, position: d.position } })
      }
    }
    finGlisser()
  })
  document.addEventListener('dragend', finGlisser)

  // ---------- position de défilement (rechargements après une modification) ----------
  var cleDefil = 'bf-defil-' + page
  try {
    var y = sessionStorage.getItem(cleDefil)
    if (y) { window.scrollTo(0, parseInt(y, 10)); sessionStorage.removeItem(cleDefil) }
  } catch (e) {}
  // départ vers une autre page de l'aperçu (lien cliqué) : l'éditeur cache le cadre jusqu'au chargement
  window.addEventListener('pagehide', function () { envoyer({ type: 'depart' }) })
  window.addEventListener('message', function (e) {
    if (!e.data || e.data.source !== 'bifrost-parent') return
    if (e.data.type === 'avant-rechargement') { try { sessionStorage.setItem(cleDefil, String(window.scrollY)) } catch (x) {} }
    else if (e.data.type === 'mode') basculerDev(!!e.data.dev)
    else if (e.data.type === 'glisser' && dev) { blocGlisse = String(e.data.bloc || '') || null }
    else if (e.data.type === 'fin-glisser') finGlisser()
    // aperçu du thème en direct, avant enregistrement
    else if (e.data.type === 'theme' && dev && /^--[\w-]+$/.test(e.data.nom || '')) {
      if (e.data.valeur) document.documentElement.style.setProperty(e.data.nom, String(e.data.valeur))
      else document.documentElement.style.removeProperty(e.data.nom)
    }
    else if (e.data.type === 'selectionner' && dev) { var el = depuisChemin(e.data.chemin || []); if (el) choisir(el, !!e.data.defiler); else deselectionner() }
  })

  envoyer({ type: 'page', titre: document.title, modele: (document.querySelector('[data-bf-page]') || {}).getAttribute ? document.querySelector('[data-bf-page]').getAttribute('data-bf-page') : null })
})()
