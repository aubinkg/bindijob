// routes/auth.js
import { Router } from 'express';
import multer from 'multer';
import { supabase } from '../supabase.js';
import path from 'path';

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });

// 🔐 Middleware d’authentification
function authGuard(req, res, next) {
  if (!req.session?.user) return res.redirect('/login');
  next();
}

// --- Page de choix du plan ---
router.get('/projets/paiement-plans', authGuard, (req, res) => {
  const user = req.session.user;
  res.render('projets/paiement-plans', {
    title: 'Choisir un plan',
    user
  });
});

// --- Affiche le formulaire de CV selon le plan choisi ---
router.get('/projets/:plan', authGuard, async (req, res) => {
  const plan = req.params.plan;
  const user = req.session.user;

  if (!['free', 'basic', 'premium'].includes(plan)) {
    return res.status(400).send('Plan inconnu');
  }

  try {
    const { data, error } = await supabase
      .from(plan)
      .select('id')
      .eq('user_id', user.id)
      .limit(1)
      .single();

    const cvDejaPublie = !!data?.id;

    res.render(`projets/${plan}`, {
      title: `Déposer un CV - ${plan.toUpperCase()}`,
      user,
      cvDejaPublie
    });
  } catch (err) {
    console.error('Erreur route GET projets/:plan:', err);
    res.status(500).send('Erreur : ' + err.message);
  }
});

// --- Soumission CV ---
router.post(
  '/projets/:plan',
  authGuard,
  upload.fields([
    { name: 'avatar', maxCount: 1 },
    { name: 'travaux1', maxCount: 1 },
    { name: 'travaux2', maxCount: 1 },
    { name: 'travaux3', maxCount: 1 },
    { name: 'travaux4', maxCount: 1 },
    { name: 'cv_pdf', maxCount: 1 }
  ]),
  async (req, res) => {
    const rawPlan = req.params.plan;
    const plan = ['free', 'basic', 'premium'].includes(rawPlan) ? rawPlan : 'premium';
    const user = req.session.user;

    const now = new Date();

    const uploadFile = async (file, filepath) => {
      if (!file) return null;
      const { error } = await supabase.storage
        .from('avatars')
        .upload(filepath, file.buffer, { contentType: file.mimetype, upsert: true });
      if (error) throw error;
      return supabase.storage.from('avatars').getPublicUrl(filepath).data.publicUrl;
    };

    try {
      const avatar_url = await uploadFile(
        req.files['avatar']?.[0],
        `avatars/${Date.now()}_avatar${path.extname(req.files['avatar']?.[0]?.originalname || '.jpg')}`
      );

      const travaux_urls = [];
      for (let i = 1; i <= 4; i++) {
        const f = req.files[`travaux${i}`]?.[0];
        travaux_urls.push(await uploadFile(f, `travaux/${Date.now()}_t${i}${f ? path.extname(f.originalname) : '.jpg'}`));
      }

      const cv_pdf_url = await uploadFile(req.files['cv_pdf']?.[0], `cv/${Date.now()}_cv.pdf`);

      const baseData = {
        user_id: user.id,
        nom: req.body.nom,
        phone: req.body.phone,
        district: req.body.district,
        disponibilite: req.body.disponibilite,
        avatar_url,
        created_at: now.toISOString(),
        expires_at: req.body.expires_at || null
      };

      let insertData = { ...baseData };

      if (plan === 'free') {
        insertData = { ...insertData, description: req.body.description, profession: req.body.profession };
      } else if (plan === 'basic') {
        insertData = { ...insertData, profession: req.body.profession, detail_profession: req.body.detail_profession };
      } else if (plan === 'premium') {
        insertData = {
          ...insertData,
          description: req.body.description,
          diplome: req.body.diplome,
          travaux1_url: travaux_urls[0],
          travaux2_url: travaux_urls[1],
          travaux3_url: travaux_urls[2],
          travaux4_url: travaux_urls[3],
          cv_pdf_url,
          profession: req.body.profession,
          poste: req.body.poste,
          email: req.body.email,
          linkedin: req.body.linkedin,
          tags_competences: req.body.tags_competences
        };
      }

      const { error } = await supabase.from(plan).insert([insertData]);
      if (error) throw error;

      res.redirect('/profil/vos-cv');
    } catch (err) {
      console.error('Erreur route POST projets/:plan:', err);
      res.status(500).send('Erreur : ' + err.message);
    }
  }
);

// --- Authentification ---
router.post('/signup', async (req, res) => {
  const { email, password } = req.body;
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) return res.status(400).send('Impossible de créer le compte');
  req.session.user = data.user;
  res.redirect('/');
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return res.status(400).send('Identifiants invalides');
  req.session.user = data.user;
  res.redirect('/');
});

router.post('/logout', async (req, res) => {
  await supabase.auth.signOut().catch(err => console.error(err));
  req.session.destroy(() => res.redirect('/'));
});

// --- Page d'accueil avec tous les CV ---
// --- Page d'accueil avec tous les CV ---
router.get('/', async (req, res) => {
  const user = req.session?.user || null;
  try {
    const tables = ['free', 'basic', 'premium'];
    let cvs = [];

    for (const table of tables) {
      const { data, error } = await supabase
        .from(table)
        .select('*');

      if (error) {
        console.error(`[Supabase] Erreur table "${table}":`, error);
        continue;
      }

      if (data?.length) {
        cvs = cvs.concat(
          data.map(cv => ({
            ...cv,
            plan: table,
            profession: cv.profession || 'Profession non renseignée',
            avatar_url: cv.avatar_url || '/images/default-avatar.png'
          }))
        );
      }
    }

    // 🔹 Debug complet pour vérifier ce qui est récupéré
    console.log('Utilisateur connecté :', user ? user.email : 'aucun');
    console.log('CVs récupérés :', cvs.length);
    cvs.forEach(cv => {
      console.log(`[${cv.plan.toUpperCase()}]`, cv.id, cv.profession);
    });

    // 🔹 Rendu de la page index avec tous les CVs
    res.render('index', {
      title: 'Accueil',
      user,
      cvs
    });
  } catch (err) {
    console.error('Erreur route GET /:', err);
    res.status(500).send('Erreur serveur : ' + err.message);
  }
});


// --- Détails du CV ---
router.get('/cv/details/:id', async (req, res) => {
  const cvId = req.params.id;
  const user = req.session?.user || null;
  const tables = ['free', 'basic', 'premium'];
  let cv = null;

  for (const table of tables) {
    const { data, error } = await supabase.from(table).select('*').eq('id', cvId).single();
    if (!error && data) { cv = { ...data, table }; break; }
  }

  if (!cv) return res.status(404).send('CV non trouvé');

  res.render('cv_details', { title: 'Détails du CV', user, cv });
});

// --- Page "Mon Profil" : liste des CV de l'utilisateur connecté
router.get('/profil/vos-cv', authGuard, async (req, res) => {
  try {
    const user = req.session.user;

    const tables = ['free', 'basic', 'premium'];
    let cvs = [];

    for (const table of tables) {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('user_id', user.id);

      if (!error && data?.length) {
        cvs = cvs.concat(data.map(cv => ({ ...cv, plan: table })));
      }
    }

    res.render('profil/vos-cv', {
      title: 'Mes CV',
      user,
      cvs
    });
  } catch (err) {
    console.error('Erreur /profil/vos-cv :', err);
    res.status(500).send('Erreur serveur : ' + err.message);
  }
});

// Page formulaire annonce
router.get('/annonceform', (req, res) => {
  res.render('projets/formulairenannonce', { 
    user: req.session.user || null,
    title: 'Déposer une annonce' // ⚡ Ajout de la variable title
  });
});
router.post('/annonces/submit', async (req, res) => {
  try {
    const userId = req.session.user ? req.session.user.id : null;

    let {
      titre, entreprise, phone, lieu, contrat, salaire,
      description, email, experience, niveau_etude,
      secteur, competences, remote, date_limite
    } = req.body;

    // 🔹 Validation côté serveur
    const requiredFields = { titre, entreprise, phone, lieu, contrat, salaire, description, email, experience, niveau_etude, secteur, date_limite };
    for (const [key, value] of Object.entries(requiredFields)) {
      if (!value || value.toString().trim() === '') {
        return res.status(400).send(`Champ obligatoire manquant ou vide: ${key}`);
      }
    }

    // 🔹 Vérifier les champs numériques
    if (isNaN(salaire) || isNaN(experience) || !/^\d+$/.test(phone)) {
      return res.status(400).send('Erreur : Les champs numériques doivent être valides.');
    }

    // 🔹 Vérifier la date
    if (isNaN(Date.parse(date_limite))) {
      return res.status(400).send('Erreur : Date limite invalide.');
    }

    // 🔹 Transformation des compétences en array
    let competencesArray = [];
    if (competences && typeof competences === 'string') {
      competencesArray = competences.split(',').map(c => c.trim()).filter(c => c);
    }

    // 🔹 Préparer l'objet annonce
    const annonce = {
      user_id: userId,
      titre,
      entreprise,
      phone,
      lieu,
      contrat,
      salaire: Number(salaire),
      description,
      email,
      experience: Number(experience),
      niveau_etude,
      secteur,
      competences: competencesArray,
      remote: !!remote,
      date_limite,
      actions_left: 0,
      visible: true,
      created_at: new Date().toISOString(),
      expires_at: threeMonthsLater.toISOString() // ✅ suppression automatique prévue
    };

    // 🔹 Insert dans Supabase
    const { data, error } = await supabase.from('annonces').insert([annonce]);
    if (error) {
      console.error('Supabase insert error:', error);
      return res.status(500).send("Erreur lors de l'enregistrement de l'annonce.");
    }

    // 🔹 Réussite
    res.render('success', {
      message: "Annonce publiée avec succès !",
      user: req.session.user || null
    });

  } catch (err) {
    console.error(err);
    res.status(500).send("Erreur serveur.");
  }
});



// Page succès (simple)
router.get('/success', (req, res) => {
  res.send("<h2>Annonce publiée avec succès ! ✅</h2><a href='/'>Retour à l'accueil</a>");
});



export default router;
