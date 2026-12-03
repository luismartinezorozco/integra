// Configuración y lógica original de INTEGRA LMS.
// Se conserva la integración con Supabase y los nombres globales usados por los eventos HTML.

tailwind.config = {
            theme: {
                extend: {
                    fontFamily: { sans: ['Inter', 'sans-serif'] },
                    colors: {
                        brand: {
                            50: '#ecfdf5',
                            100: '#d1fae5',
                            500: '#10b981',
                            600: '#059669',
                            700: '#047857',
                            900: '#064e3b'
                        },
                        slate: {
                            850: '#1e293b',
                            900: '#0f172a',
                            950: '#020617'
                        }
                    }
                }
            }
        }

const SUPABASE_URL = "https://ywvndnoxnlnwbkrligwi.supabase.co";
        const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3dm5kbm94bmxud2JrcmxpZ3dpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NzEyODMsImV4cCI6MjA5MDE0NzI4M30.t_z791qI1-7P4O1vLCl8rZ_G0n00Q79o85e2e-x7k8s";

        // Almacenamiento resiliente compatible con iframes sandbox y equipos compartidos (sesión por pestaña)
        const safeAuthStorage = (() => {
            const memoryStore = {};
            return {
                getItem: (key) => {
                    try { return window.sessionStorage.getItem(key); } catch (e) { return memoryStore[key] ?? null; }
                },
                setItem: (key, value) => {
                    try { window.sessionStorage.setItem(key, value); } catch (e) { memoryStore[key] = String(value); }
                },
                removeItem: (key) => {
                    try { window.sessionStorage.removeItem(key); } catch (e) { delete memoryStore[key]; }
                }
            };
        })();

        const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true,
                storage: safeAuthStorage
            }
        });

        const MODULE_CATALOG = [
            { key: 'students', name: 'Estudiantes' },
            { key: 'programs', name: 'Programas' },
            { key: 'assignments', name: 'Actividades' },
            { key: 'grades', name: 'Calificaciones' },
            { key: 'attendance', name: 'Asistencia' },
            { key: 'accounting', name: 'Contabilidad' },
            { key: 'docs', name: 'Documentos' },
            { key: 'chat_messages', name: 'Mensajería' }
        ];

        // SEGURIDAD: Sanitización XSS y validación estricta de URLs
        const security = {
            escapeHtml: (str) => {
                if (str === null || str === undefined) return '';
                return String(str)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
            },
            safeUrl: (url, fallback = '') => {
                if (!url) return fallback;
                const s = String(url).trim();
                if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(s) || /^https?:\/\//i.test(s) || s.startsWith('./') || s.startsWith('/')) {
                    return s.replace(/"/g, '%22');
                }
                return fallback;
            },
            defaultAvatar: (name) => {
                const initials = (name || 'U').substring(0, 2).toUpperCase().replace(/[^A-Z0-9]/g, 'U');
                return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="%230f172a"/><text x="50" y="57" font-family="Inter,Arial" font-size="36" font-weight="700" fill="%2334d399" text-anchor="middle">${initials}</text></svg>`;
            },
            isStoragePath: (val) => {
                if (!val) return false;
                const s = String(val).trim();
                return s.startsWith('avatars/') || s.startsWith('inst_');
            },
            resolveAvatarUrl: async (rawVal, fallbackName = 'U') => {
                if (!rawVal) return security.defaultAvatar(fallbackName);
                const s = String(rawVal).trim();
                if (security.isStoragePath(s)) {
                    try {
                        const { data, error } = await supabaseClient.storage.from('integra-files').createSignedUrl(s, 3600);
                        if (!error && data?.signedUrl) return data.signedUrl;
                    } catch (e) {}
                    return security.defaultAvatar(fallbackName);
                }
                return security.safeUrl(s, security.defaultAvatar(fallbackName));
            }
        };

        // MAPEO CAMELCASE <-> SNAKE_CASE
        const sbMapper = {
            toCamel: (row) => {
                if (!row || typeof row !== 'object') return row;
                const out = {};
                for (const k in row) {
                    const camel = k.replace(/_([a-z])/g, (_, l) => l.toUpperCase());
                    out[camel] = row[k];
                }
                return out;
            },
            toSnake: (obj) => {
                if (!obj || typeof obj !== 'object') return obj;
                const out = {};
                for (const k in obj) {
                    if (k === 'pass') continue;
                    const snake = k.replace(/[A-Z]/g, l => '_' + l.toLowerCase());
                    out[snake] = obj[k];
                }
                return out;
            }
        };

        // CAPA DE DATOS EN MEMORIA HIDRATADA POR SUPABASE RLS
        const db = {
            data: {
                institutions: [],
                users: [],
                programs: [],
                assignments: [],
                grades: [],
                attendance: [],
                accounting: [],
                docs: [],
                chatMessages: [],
                coordinatorPermissions: [],
                globalStats: null
            },
            tableMap: {
                institutions: 'institutions',
                users: 'users',
                programs: 'programs',
                assignments: 'assignments',
                grades: 'grades',
                attendance: 'attendance',
                accounting: 'accounting',
                docs: 'docs',
                chatMessages: 'chat_messages',
                coordinatorPermissions: 'coordinator_permissions'
            },
            async hydrateForCurrentUser() {
                const user = auth.currentUser;
                if (!user) return;
                const role = user.role;

                this.data = {
                    institutions: [],
                    users: [],
                    programs: [],
                    assignments: [],
                    grades: [],
                    attendance: [],
                    accounting: [],
                    docs: [],
                    chatMessages: [],
                    coordinatorPermissions: [],
                    globalStats: null
                };

                const loadTable = async (key) => {
                    const sbName = this.tableMap[key];
                    const { data, error } = await supabaseClient.from(sbName).select('*');
                    if (error) {
                        console.warn(`RLS/Query notice en ${sbName}:`, error.message);
                        this.data[key] = [];
                        return;
                    }
                    this.data[key] = (data || []).map(sbMapper.toCamel);
                };

                if (role === 'admin') {
                    await Promise.all([
                        loadTable('institutions'),
                        loadTable('users'),
                        loadTable('chatMessages')
                    ]);
                    const { data: stats } = await supabaseClient.rpc('get_global_stats');
                    this.data.globalStats = stats || { total_institutions: 0, total_rectors: 0, total_students: 0, total_programs: 0 };
                    return;
                }

                const tasks = [
                    loadTable('institutions'),
                    loadTable('users'),
                    loadTable('programs'),
                    loadTable('assignments')
                ];

                if (role === 'rector') {
                    tasks.push(
                        loadTable('coordinatorPermissions'),
                        loadTable('grades'),
                        loadTable('attendance'),
                        loadTable('accounting'),
                        loadTable('docs'),
                        loadTable('chatMessages')
                    );
                } else if (role === 'coordinador') {
                    tasks.push(loadTable('coordinatorPermissions'));
                    if (auth.can('grades', 'view')) tasks.push(loadTable('grades'));
                    if (auth.can('attendance', 'view')) tasks.push(loadTable('attendance'));
                    if (auth.can('accounting', 'view')) tasks.push(loadTable('accounting'));
                    if (auth.can('docs', 'view')) tasks.push(loadTable('docs'));
                    if (auth.can('chat_messages', 'view')) tasks.push(loadTable('chatMessages'));
                } else if (role === 'profesor') {
                    tasks.push(
                        loadTable('grades'),
                        loadTable('attendance'),
                        loadTable('chatMessages')
                    );
                } else if (role === 'estudiante') {
                    tasks.push(
                        loadTable('grades'),
                        loadTable('accounting'),
                        loadTable('docs')
                    );
                }

                await Promise.all(tasks);

                // Firmar avatares almacenados en Storage privado
                await Promise.all((this.data.users || []).map(async (u) => {
                    if (u.avatar && security.isStoragePath(u.avatar)) {
                        u.avatarPath = u.avatar;
                        u.avatar = await security.resolveAvatarUrl(u.avatar, u.name);
                    }
                }));
            },
            get(col) {
                return this.data[col] || [];
            },
            async insertRecord(col, item) {
                const sbName = this.tableMap[col];
                const payload = sbMapper.toSnake(item);
                const { data, error } = await supabaseClient.from(sbName).insert(payload).select().single();
                if (error) throw new Error(error.message);
                const saved = sbMapper.toCamel(data);
                this.data[col].push(saved);
                return saved;
            },
            async updateRecord(col, id, patch) {
                const sbName = this.tableMap[col];
                const payload = sbMapper.toSnake(patch);
                const { data, error } = await supabaseClient.from(sbName).update(payload).eq('id', id).select().single();
                if (error) throw new Error(error.message);
                const updated = sbMapper.toCamel(data);
                const idx = this.data[col].findIndex(x => String(x.id) === String(id));
                if (idx >= 0) this.data[col][idx] = updated;
                return updated;
            },
            async deleteItem(col, id) {
                const sbName = this.tableMap[col];
                const { error } = await supabaseClient.from(sbName).delete().eq('id', id);
                if (error) throw new Error(error.message);
                this.data[col] = this.data[col].filter(x => String(x.id) !== String(id));
            }
        };

        // AUTENTICACIÓN NATIVA CON SUPABASE AUTH
        const auth = {
            currentUser: null,
            currentInstitution: null,
            modulePermissions: {},
            realtimeChannel: null,

            switchAuthBox(mode) {
                ['login', 'recovery', 'reset'].forEach(box => {
                    const el = document.getElementById(`auth-box-${box}`);
                    if (el) el.classList.toggle('hidden', box !== mode);
                });
                lucide.createIcons();
            },

            can(moduleKey, action = 'view') {
                const u = this.currentUser;
                if (!u) return false;
                if (u.role === 'rector') return true;
                if (u.role === 'admin') return moduleKey === 'chat_messages';
                if (u.role === 'coordinador') {
                    const perm = this.modulePermissions[moduleKey];
                    if (!perm) return false;
                    if (action === 'view' || action === 'select') return !!perm.can_view;
                    if (action === 'create' || action === 'insert') return !!perm.can_create;
                    if (action === 'update') return !!perm.can_update;
                    if (action === 'delete') return !!perm.can_delete;
                    return false;
                }
                if (u.role === 'profesor') {
                    return ['programs', 'assignments', 'grades', 'attendance', 'chat_messages'].includes(moduleKey) && ['view', 'create', 'update'].includes(action);
                }
                if (u.role === 'estudiante') {
                    return ['programs', 'assignments', 'grades', 'accounting', 'docs'].includes(moduleKey) && action === 'view';
                }
                return false;
            },

            async login(e) {
                e.preventDefault();
                const btn = document.getElementById('btn-login-submit');
                const identifier = document.getElementById('login-user').value.trim();
                const pass = document.getElementById('login-pass').value;

                if (!identifier || !pass) return;
                btn.disabled = true;
                btn.innerHTML = '<span>Verificando identidad...</span>';

                try {
                    const { data: resolvedEmail, error: resErr } = await supabaseClient.rpc('resolve_login_email', {
                        p_identifier: identifier
                    });

                    if (resErr || !resolvedEmail) {
                        throw new Error(resErr?.message || 'Credenciales inválidas o cuenta no activada.');
                    }

                    const { error: signInErr } = await supabaseClient.auth.signInWithPassword({
                        email: resolvedEmail,
                        password: pass
                    });

                    if (signInErr) {
                        try { await supabaseClient.rpc('record_login_result', { p_identifier: identifier, p_success: false }); } catch (_) {}
                        throw new Error('Credenciales inválidas o cuenta no activada.');
                    }

                    try { await supabaseClient.rpc('record_login_result', { p_identifier: identifier, p_success: true }); } catch (_) {}
                    await this.loadAuthenticatedContext(true);
                } catch (err) {
                    ui.showModal('Acceso Denegado', `<p class="text-slate-600">${security.escapeHtml(err.message)}</p>`);
                } finally {
                    btn.disabled = false;
                    btn.innerHTML = '<span>Ingresar a la Plataforma</span><i data-lucide="arrow-right" class="w-4 h-4"></i>';
                    lucide.createIcons();
                }
            },

            async requestPasswordReset(e) {
                e.preventDefault();
                const email = document.getElementById('recovery-email').value.trim().toLowerCase();
                if (!email) return;

                const btn = document.getElementById('btn-recovery-submit');
                btn.disabled = true;

                try {
                    const redirectUrl = window.location.origin + window.location.pathname;
                    await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl });
                    ui.showModal(
                        'Solicitud Procesada',
                        `<p>Si el correo <strong>${security.escapeHtml(email)}</strong> está registrado en INTEGRA LMS, recibirás en pocos minutos un enlace seguro para activar o restablecer tu contraseña.</p>`
                    );
                    this.switchAuthBox('login');
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                } finally {
                    btn.disabled = false;
                }
            },

            async completePasswordReset(e) {
                e.preventDefault();
                const p1 = document.getElementById('reset-new-pass').value;
                const p2 = document.getElementById('reset-confirm-pass').value;

                if (p1.length < 8) return ui.showModal('Seguridad', '<p>La contraseña debe tener al menos 8 caracteres.</p>');
                if (p1 !== p2) return ui.showModal('Validación', '<p>Las contraseñas no coinciden.</p>');

                const btn = document.getElementById('btn-reset-submit');
                btn.disabled = true;

                try {
                    const { error } = await supabaseClient.auth.updateUser({ password: p1 });
                    if (error) throw error;
                    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
                    await this.loadAuthenticatedContext(true);
                    ui.showModal('Contraseña Actualizada', '<p>Tu contraseña ha sido configurada exitosamente.</p>');
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                } finally {
                    btn.disabled = false;
                }
            },

            async loadAuthenticatedContext(markOnline = false) {
                const { data: ctx, error } = await supabaseClient.rpc('get_my_integra_context');
                if (error || !ctx || !ctx.user) {
                    await supabaseClient.auth.signOut();
                    throw new Error('Tu cuenta no tiene un perfil institucional activo. Contacta al administrador.');
                }

                const mappedUser = sbMapper.toCamel(ctx.user);
                if (mappedUser.avatar && security.isStoragePath(mappedUser.avatar)) {
                    mappedUser.avatarPath = mappedUser.avatar;
                    mappedUser.avatar = await security.resolveAvatarUrl(mappedUser.avatar, mappedUser.name);
                }

                this.currentUser = mappedUser;
                this.currentInstitution = ctx.institution ? sbMapper.toCamel(ctx.institution) : null;
                this.modulePermissions = {};

                if (Array.isArray(ctx.module_permissions)) {
                    ctx.module_permissions.forEach(p => {
                        this.modulePermissions[p.module_key] = p;
                    });
                }

                if (markOnline) {
                    await supabaseClient.rpc('set_my_online_status', { p_is_online: true });
                    this.currentUser.isOnline = true;
                }

                await db.hydrateForCurrentUser();
                this.setupRealtime();
                ui.initApp();
            },

            setupRealtime() {
                if (this.realtimeChannel) {
                    supabaseClient.removeChannel(this.realtimeChannel);
                    this.realtimeChannel = null;
                }

                if (!this.currentUser || this.currentUser.role === 'estudiante') return;

                this.realtimeChannel = supabaseClient
                    .channel('integra-realtime')
                    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (payload) => {
                        const msg = sbMapper.toCamel(payload.new);
                        if (String(msg.fromId) === String(this.currentUser.id) || String(msg.toId) === String(this.currentUser.id)) {
                            if (!db.data.chatMessages.some(m => String(m.id) === String(msg.id))) {
                                db.data.chatMessages.push(msg);
                                ui.updateUnreadBadge();
                                if (ui.currentRoute === 'chat') chat.renderChatWindow();
                            }
                        }
                    })
                    .subscribe();
            },

            async logout() {
                try {
                    if (this.currentUser) {
                        try { await supabaseClient.rpc('set_my_online_status', { p_is_online: false }); } catch (_) {}
                    }
                    if (this.realtimeChannel) {
                        supabaseClient.removeChannel(this.realtimeChannel);
                        this.realtimeChannel = null;
                    }
                    await supabaseClient.auth.signOut();
                } catch (e) {}

                this.currentUser = null;
                this.currentInstitution = null;
                this.modulePermissions = {};
                db.data = {
                    institutions: [], users: [], programs: [], assignments: [],
                    grades: [], attendance: [], accounting: [], docs: [],
                    chatMessages: [], coordinatorPermissions: [], globalStats: null
                };

                document.getElementById('app-wrapper').classList.add('hidden');
                document.getElementById('login-view').classList.remove('hidden');
                this.switchAuthBox('login');
                const passEl = document.getElementById('login-pass');
                if (passEl) passEl.value = '';
            },

            async checkSession() {
                const hash = window.location.hash || '';
                const isRecoveryFlow = hash.includes('type=recovery');

                const { data: { session } } = await supabaseClient.auth.getSession();

                if (isRecoveryFlow && session) {
                    document.getElementById('login-view').classList.remove('hidden');
                    document.getElementById('app-wrapper').classList.add('hidden');
                    this.switchAuthBox('reset');
                    return;
                }

                if (session) {
                    try {
                        await this.loadAuthenticatedContext(true);
                    } catch (e) {
                        console.warn('Sesión previa expirada o inválida:', e.message);
                    }
                }
            }
        };

        // GESTIÓN DE MENSAJERÍA (CHAT EN TIEMPO REAL)
        const chat = {
            selectedUserId: null,
            renderChatWindow() {
                const container = document.getElementById('chat-messages-box');
                if (!container) return;
                const me = auth.currentUser;
                const other = db.get('users').find(u => String(u.id) === String(this.selectedUserId));
                if (!other) {
                    container.innerHTML = `
                        <div class="h-full flex flex-col items-center justify-center text-slate-400 p-6 text-center">
                            <div class="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center mb-3">
                                <i data-lucide="messages-square" class="w-6 h-6 text-slate-400"></i>
                            </div>
                            <p class="text-sm font-medium text-slate-600">Selecciona un contacto</p>
                            <p class="text-xs mt-1">Inicia una conversación directa y encriptada</p>
                        </div>`;
                    lucide.createIcons();
                    return;
                }

                const msgs = db.get('chatMessages')
                    .filter(m => (String(m.fromId) === String(me.id) && String(m.toId) === String(other.id)) || (String(m.fromId) === String(other.id) && String(m.toId) === String(me.id)))
                    .sort((a, b) => Number(a.timestamp) - Number(b.timestamp));

                let hasUnread = false;
                msgs.forEach(m => {
                    if (String(m.toId) === String(me.id) && !m.read) {
                        m.read = true;
                        hasUnread = true;
                        db.updateRecord('chatMessages', m.id, { read: true }).catch(() => {});
                    }
                });
                if (hasUnread) ui.updateUnreadBadge();

                if (msgs.length === 0) {
                    container.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">No hay mensajes aún. Envía el primero.</div>`;
                    return;
                }

                container.innerHTML = msgs.map(m => {
                    const isMine = String(m.fromId) === String(me.id);
                    const time = new Date(Number(m.timestamp)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                    return `
                        <div class="flex ${isMine ? 'justify-end' : 'justify-start'} mb-3">
                            <div class="max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${isMine ? 'bg-slate-900 text-white rounded-br-xs' : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'}">
                                <p class="leading-relaxed break-words">${security.escapeHtml(m.text)}</p>
                                <span class="block text-[10px] mt-1 ${isMine ? 'text-slate-400 text-right' : 'text-slate-400'}">${security.escapeHtml(time)}</span>
                            </div>
                        </div>`;
                }).join('');
                container.scrollTop = container.scrollHeight;
            },
            async sendMessage(e) {
                e.preventDefault();
                const input = document.getElementById('chat-input');
                const text = input.value.trim();
                if (!text || !this.selectedUserId) return;
                input.value = '';
                try {
                    await db.insertRecord('chatMessages', {
                        fromId: auth.currentUser.id,
                        toId: this.selectedUserId,
                        text: text,
                        timestamp: Date.now(),
                        read: false
                    });
                    this.renderChatWindow();
                } catch (err) {
                    ui.showModal('Error de Mensajería', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            selectContact(id) {
                this.selectedUserId = id;
                const other = db.get('users').find(u => String(u.id) === String(id));
                const headerEl = document.getElementById('chat-active-header');
                if (headerEl && other) {
                    const avatarUrl = security.safeUrl(other.avatar, security.defaultAvatar(other.name));
                    headerEl.innerHTML = `
                        <div class="flex items-center gap-3">
                            <div class="relative">
                                <img src="${avatarUrl}" class="w-9 h-9 rounded-lg object-cover bg-slate-100">
                                <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${other.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
                            </div>
                            <div>
                                <p class="text-sm font-bold text-slate-800 leading-none">${security.escapeHtml(other.name)} ${security.escapeHtml(other.lastName || '')}</p>
                                <p class="text-[11px] text-slate-500 capitalize mt-1">${security.escapeHtml(other.role)} • ${other.isOnline ? 'En línea' : 'Desconectado'}</p>
                            </div>
                        </div>`;
                }
                document.getElementById('chat-form-box')?.classList.remove('hidden');
                this.renderChatWindow();
                document.querySelectorAll('.chat-contact-btn').forEach(b => {
                    b.classList.toggle('bg-brand-50', String(b.dataset.id) === String(id));
                    b.classList.toggle('border-brand-200', String(b.dataset.id) === String(id));
                });
            }
        };

        // INTERFAZ Y VISTAS
        const ui = {
            currentRoute: 'dashboard',
            toggleSidebar() {
                document.getElementById('sidebar').classList.toggle('-translate-x-full');
                document.getElementById('mobile-backdrop').classList.toggle('hidden');
            },
            toggleLoginPass() {
                const input = document.getElementById('login-pass');
                const icon = document.getElementById('login-pass-icon');
                if (input.type === 'password') {
                    input.type = 'text';
                    icon.setAttribute('data-lucide', 'eye-off');
                } else {
                    input.type = 'password';
                    icon.setAttribute('data-lucide', 'eye');
                }
                lucide.createIcons();
            },
            showModal(title, htmlContent, buttons = [{ text: 'Entendido', class: 'bg-slate-900 hover:bg-slate-800 text-white', onclick: 'ui.closeModal()' }]) {
                document.getElementById('modal-title').innerText = title;
                document.getElementById('modal-body').innerHTML = htmlContent;
                const footer = document.getElementById('modal-footer');
                footer.innerHTML = buttons.map(b => `<button onclick="${b.onclick}" class="px-4 py-2 rounded-xl text-xs font-semibold transition ${b.class}">${security.escapeHtml(b.text)}</button>`).join('');
                document.getElementById('global-modal').classList.remove('hidden');
                lucide.createIcons();
            },
            closeModal() {
                document.getElementById('global-modal').classList.add('hidden');
            },
            updateUnreadBadge() {
                const me = auth.currentUser;
                if (!me) return;
                const badge = document.getElementById('header-unread-badge');
                const chatBtn = document.getElementById('header-chat-btn');
                if (me.role === 'estudiante' || !auth.can('chat_messages', 'view')) {
                    if (chatBtn) chatBtn.classList.add('hidden');
                    return;
                }
                if (chatBtn) chatBtn.classList.remove('hidden');
                const unread = db.get('chatMessages').filter(m => String(m.toId) === String(me.id) && !m.read).length;
                if (badge) badge.classList.toggle('hidden', unread === 0);
            },
            initApp() {
                const u = auth.currentUser;
                document.getElementById('login-view').classList.add('hidden');
                document.getElementById('app-wrapper').classList.remove('hidden');

                const avatar = security.safeUrl(u.avatar, security.defaultAvatar(u.name));
                document.getElementById('sidebar-avatar').src = avatar;
                document.getElementById('header-avatar').src = avatar;
                document.getElementById('sidebar-user-name').innerText = `${u.name} ${u.lastName || ''}`.trim();
                document.getElementById('header-user-name').innerText = u.name;
                document.getElementById('sidebar-user-role').innerText = u.role.toUpperCase();

                const inst = auth.currentInstitution;
                document.getElementById('sidebar-inst-tag').innerText = inst ? inst.name : 'Super Administración';

                this.buildMenu();
                this.updateUnreadBadge();
                this.navigate('dashboard');
            },
            buildMenu() {
                const role = auth.currentUser.role;
                const nav = document.getElementById('sidebar-nav');
                let items = [];

                if (role === 'admin') {
                    items = [
                        { id: 'dashboard', label: 'Resumen Global', icon: 'layout-dashboard' },
                        { id: 'institutions', label: 'Instituciones', icon: 'building-2' },
                        { id: 'users', label: 'Rectores', icon: 'shield-check' },
                        { id: 'chat', label: 'Mensajería', icon: 'message-square' }
                    ];
                } else if (role === 'rector') {
                    items = [
                        { id: 'dashboard', label: 'Inicio', icon: 'layout-dashboard' },
                        { id: 'users', label: 'Personal y Permisos', icon: 'users' },
                        { id: 'students', label: 'Estudiantes', icon: 'graduation-cap' },
                        { id: 'programs', label: 'Programas', icon: 'book-open' },
                        { id: 'assignments', label: 'Actividades', icon: 'calendar-check' },
                        { id: 'accounting', label: 'Contabilidad', icon: 'wallet' },
                        { id: 'tutors', label: 'Tutores en Red', icon: 'radio' },
                        { id: 'chat', label: 'Mensajería', icon: 'message-square' }
                    ];
                } else if (role === 'coordinador') {
                    items.push({ id: 'dashboard', label: 'Inicio', icon: 'layout-dashboard' });
                    if (auth.can('students', 'view')) items.push({ id: 'students', label: 'Estudiantes', icon: 'graduation-cap' });
                    if (auth.can('programs', 'view')) items.push({ id: 'programs', label: 'Programas', icon: 'book-open' });
                    if (auth.can('assignments', 'view')) items.push({ id: 'assignments', label: 'Actividades', icon: 'calendar-check' });
                    if (auth.can('accounting', 'view')) items.push({ id: 'accounting', label: 'Contabilidad', icon: 'wallet' });
                    items.push({ id: 'tutors', label: 'Tutores en Red', icon: 'radio' });
                    if (auth.can('chat_messages', 'view')) items.push({ id: 'chat', label: 'Mensajería', icon: 'message-square' });
                } else if (role === 'profesor') {
                    items = [
                        { id: 'dashboard', label: 'Mis Cursos', icon: 'layout-dashboard' },
                        { id: 'grades', label: 'Calificaciones', icon: 'award' },
                        { id: 'attendance', label: 'Asistencia', icon: 'clipboard-check' },
                        { id: 'chat', label: 'Mensajería', icon: 'message-square' }
                    ];
                } else if (role === 'estudiante') {
                    items = [
                        { id: 'dashboard', label: 'Mi Resumen', icon: 'layout-dashboard' },
                        { id: 'my-grades', label: 'Calificaciones', icon: 'award' },
                        { id: 'my-payments', label: 'Estado Financiero', icon: 'receipt' },
                        { id: 'my-docs', label: 'Mis Documentos', icon: 'file-text' }
                    ];
                }

                nav.innerHTML = items.map(i => `
                    <button onclick="ui.navigate('${i.id}')" data-route="${i.id}" class="nav-item w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-xs font-medium nav-inactive">
                        <i data-lucide="${i.icon}" class="w-4 h-4 shrink-0"></i>
                        <span>${security.escapeHtml(i.label)}</span>
                    </button>
                `).join('');
                lucide.createIcons();
            },
            navigate(route) {
                this.currentRoute = route;
                document.querySelectorAll('.nav-item').forEach(el => {
                    const active = el.dataset.route === route;
                    el.classList.toggle('nav-active', active);
                    el.classList.toggle('nav-inactive', !active);
                });

                if (window.innerWidth < 1024) {
                    document.getElementById('sidebar').classList.add('-translate-x-full');
                    document.getElementById('mobile-backdrop').classList.add('hidden');
                }

                const titles = {
                    dashboard: ['Panel de Control', 'Indicadores y actividad reciente'],
                    institutions: ['Instituciones Educativas', 'Administración de sedes afiliadas'],
                    users: ['Gestión de Personal y Permisos', 'Administración de roles y permisos granulares'],
                    students: ['Estudiantes', 'Base de datos académica y matrícula'],
                    programs: ['Programas Académicos', 'Planes de estudio, módulos y fechas de cierre'],
                    assignments: ['Asignación Académica', 'Vinculación de docentes, salones y alumnos'],
                    accounting: ['Contabilidad y Tesorería', 'Control de ingresos, egresos y recibos'],
                    tutors: ['Monitor de Tutores', 'Estado de conexión del cuerpo docente'],
                    chat: ['Mensajería Interna', 'Comunicación directa entre personal autorizado'],
                    grades: ['Registro de Calificaciones', 'Evaluación por módulo académico'],
                    attendance: ['Control de Asistencia', 'Registro diario por grupo'],
                    'my-grades': ['Mis Calificaciones', 'Historial académico por programa'],
                    'my-payments': ['Estado Financiero', 'Pagos realizados y recibos de caja'],
                    'my-docs': ['Mis Documentos', 'Certificados y documentación institucional'],
                    profile: ['Mi Perfil', 'Configuración de cuenta y seguridad']
                };

                const [t, sub] = titles[route] || ['INTEGRA LMS', ''];
                document.getElementById('header-title').innerText = t;
                document.getElementById('header-subtitle').innerText = sub;

                const container = document.getElementById('view-container');
                container.classList.remove('fade-in');
                void container.offsetWidth;
                container.classList.add('fade-in');

                switch (route) {
                    case 'dashboard': this.renderDashboard(container); break;
                    case 'institutions': this.renderInstitutions(container); break;
                    case 'users': this.renderUsers(container); break;
                    case 'students': this.renderStudents(container); break;
                    case 'programs': this.renderPrograms(container); break;
                    case 'assignments': this.renderAssignments(container); break;
                    case 'accounting': this.renderAccounting(container); break;
                    case 'tutors': this.renderTutors(container); break;
                    case 'chat': this.renderChat(container); break;
                    case 'grades': this.renderGrades(container); break;
                    case 'attendance': this.renderAttendance(container); break;
                    case 'my-grades': this.renderStudentGrades(container); break;
                    case 'my-payments': this.renderStudentPayments(container); break;
                    case 'my-docs': this.renderStudentDocs(container); break;
                    case 'profile': this.renderProfile(container); break;
                }
                lucide.createIcons();
            },

            renderDashboard(container) {
                const u = auth.currentUser;
                const inst = auth.currentInstitution;

                if (u.role === 'admin') {
                    const insts = db.get('institutions');
                    const rectors = db.get('users').filter(x => x.role === 'rector');
                    const stats = db.data.globalStats || {};
                    container.innerHTML = `
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
                            ${this.statCard('Instituciones Activas', stats.total_institutions ?? insts.length, 'building-2', 'emerald')}
                            ${this.statCard('Rectores Asignados', stats.total_rectors ?? rectors.length, 'shield-check', 'blue')}
                            ${this.statCard('Estudiantes Globales', stats.total_students ?? 0, 'graduation-cap', 'indigo')}
                            ${this.statCard('Programas Creados', stats.total_programs ?? 0, 'book-open', 'amber')}
                        </div>
                        <div class="card-elevated rounded-2xl p-6">
                            <h3 class="font-bold text-slate-900 mb-4">Instituciones Registradas</h3>
                            <div class="overflow-x-auto">
                                <table class="w-full text-left text-sm">
                                    <thead>
                                        <tr class="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400">
                                            <th class="pb-3">Institución</th>
                                            <th class="pb-3">NIT</th>
                                            <th class="pb-3">Rector</th>
                                            <th class="pb-3 text-right">Estado</th>
                                        </tr>
                                    </thead>
                                    <tbody class="divide-y divide-slate-100">
                                        ${insts.map(i => {
                                            const r = rectors.find(x => String(x.instId) === String(i.id));
                                            return `
                                                <tr>
                                                    <td class="py-3.5 font-semibold text-slate-800">${security.escapeHtml(i.name)}</td>
                                                    <td class="py-3.5 text-slate-500 font-mono text-xs">${security.escapeHtml(i.nit)}</td>
                                                    <td class="py-3.5 text-slate-600">${r ? security.escapeHtml(r.name) : '<span class="text-amber-600 text-xs font-medium">Sin asignar</span>'}</td>
                                                    <td class="py-3.5 text-right"><span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700">Activa</span></td>
                                                </tr>`;
                                        }).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>`;
                    return;
                }

                if (u.role === 'rector' || u.role === 'coordinador') {
                    const students = db.get('users').filter(x => x.role === 'estudiante');
                    const teachers = db.get('users').filter(x => x.role === 'profesor');
                    const progs = db.get('programs');
                    const acc = db.get('accounting');
                    const balance = acc.reduce((sum, a) => a.type === 'ingreso' ? sum + Number(a.amount) : sum - Number(a.amount), 0);

                    container.innerHTML = `
                        <div class="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 mb-8 relative overflow-hidden flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                            <div class="relative z-10">
                                <span class="text-xs font-bold uppercase tracking-widest text-brand-400">${security.escapeHtml(inst?.name || '')}</span>
                                <h2 class="text-2xl sm:text-3xl font-extrabold mt-1">Bienvenido, ${security.escapeHtml(u.name)}</h2>
                                <p class="text-slate-400 text-sm mt-1">NIT ${security.escapeHtml(inst?.nit || '')} • ${security.escapeHtml(inst?.address || '')}</p>
                            </div>
                            <div class="relative z-10 flex gap-2.5">
                                ${auth.can('students', 'create') ? `<button onclick="ui.navigate('students')" class="bg-brand-600 hover:bg-brand-500 text-white px-4 py-2.5 rounded-xl text-xs font-semibold transition">Matricular Estudiante</button>` : ''}
                            </div>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                            ${auth.can('students', 'view') ? this.statCard('Estudiantes', students.length, 'graduation-cap', 'emerald') : ''}
                            ${this.statCard('Docentes', teachers.length, 'users', 'blue')}
                            ${auth.can('programs', 'view') ? this.statCard('Programas', progs.length, 'book-open', 'indigo') : ''}
                            ${auth.can('accounting', 'view') ? this.statCard('Balance Caja', '$' + balance.toLocaleString('es-CO'), 'wallet', 'amber') : ''}
                        </div>`;
                    return;
                }

                if (u.role === 'profesor') {
                    const assigns = db.get('assignments').filter(a => String(a.teacherId) === String(u.id));
                    container.innerHTML = `
                        <div class="mb-6">
                            <h3 class="text-lg font-bold text-slate-900">Mis Grupos Asignados (${assigns.length})</h3>
                            <p class="text-xs text-slate-500">Selecciona una acción rápida para gestionar notas o asistencia</p>
                        </div>
                        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                            ${assigns.length === 0 ? `<div class="col-span-full card-elevated rounded-2xl p-8 text-center text-slate-400 text-sm">Aún no tienes grupos asignados.</div>` : assigns.map(a => {
                                const prog = db.get('programs').find(p => String(p.id) === String(a.programId));
                                return `
                                    <div class="card-elevated rounded-2xl p-5 flex flex-col justify-between">
                                        <div>
                                            <div class="flex justify-between items-start gap-2 mb-3">
                                                <span class="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 text-xs font-bold">${security.escapeHtml(a.salon)}</span>
                                                <span class="text-xs text-slate-400 font-medium">${(a.studentIds || []).length} alumnos</span>
                                            </div>
                                            <h4 class="font-bold text-slate-900 text-base">${security.escapeHtml(prog?.name || 'Programa')}</h4>
                                            <p class="text-xs text-slate-500 mt-1">Cierre: ${security.escapeHtml(prog?.fechaCierre || 'Abierto')}</p>
                                        </div>
                                        <div class="grid grid-cols-2 gap-2 mt-5 pt-4 border-t border-slate-100">
                                            <button onclick="ui.navigate('grades')" class="py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition">Notas</button>
                                            <button onclick="ui.navigate('attendance')" class="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition">Asistencia</button>
                                        </div>
                                    </div>`;
                            }).join('')}
                        </div>`;
                    return;
                }

                if (u.role === 'estudiante') {
                    const grades = db.get('grades').filter(g => String(g.studentId) === String(u.id));
                    const avg = grades.length ? (grades.reduce((s, g) => s + Number(g.grade), 0) / grades.length).toFixed(2) : 'N/A';
                    const docs = db.get('docs').filter(d => String(d.studentId) === String(u.id));
                    container.innerHTML = `
                        <div class="bg-slate-900 text-white rounded-2xl p-6 sm:p-8 mb-8">
                            <span class="text-xs font-bold uppercase tracking-widest text-brand-400">Portal del Estudiante</span>
                            <h2 class="text-2xl font-extrabold mt-1">Hola, ${security.escapeHtml(u.name)} ${security.escapeHtml(u.lastName || '')}</h2>
                            <p class="text-slate-400 text-xs mt-1">Doc: ${security.escapeHtml(u.document || 'N/A')} • Sede: ${security.escapeHtml(u.sede || 'Principal')} • Periodo: ${security.escapeHtml(u.periodo || 'Actual')}</p>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-5">
                            ${this.statCard('Promedio Acumulado', avg, 'award', 'emerald')}
                            ${this.statCard('Módulos Evaluados', grades.length, 'book-open', 'blue')}
                            ${this.statCard('Documentos Emitidos', docs.length, 'file-text', 'indigo')}
                        </div>`;
                }
            },

            statCard(label, value, icon, color) {
                const colors = {
                    emerald: 'bg-emerald-50 text-emerald-600',
                    blue: 'bg-blue-50 text-blue-600',
                    indigo: 'bg-indigo-50 text-indigo-600',
                    amber: 'bg-amber-50 text-amber-600'
                };
                return `
                    <div class="card-elevated rounded-2xl p-5 flex items-center gap-4">
                        <div class="w-12 h-12 rounded-xl ${colors[color] || colors.emerald} flex items-center justify-center shrink-0">
                            <i data-lucide="${icon}" class="w-6 h-6"></i>
                        </div>
                        <div class="min-w-0">
                            <p class="text-xs font-medium text-slate-500 truncate">${security.escapeHtml(label)}</p>
                            <p class="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">${security.escapeHtml(value)}</p>
                        </div>
                    </div>`;
            },

            renderInstitutions(container) {
                const insts = db.get('institutions');
                container.innerHTML = `
                    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div class="card-elevated rounded-2xl p-6 h-fit">
                            <h3 class="font-bold text-slate-900 mb-4">Registrar Institución</h3>
                            <form onsubmit="logic.saveInstitution(event)" class="space-y-3.5">
                                <input type="hidden" id="inst-id">
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Nombre Oficial</label>
                                    <input type="text" id="inst-name" required class="input-clean">
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">NIT</label>
                                    <input type="text" id="inst-nit" required class="input-clean">
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Dirección</label>
                                    <input type="text" id="inst-addr" required class="input-clean">
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Teléfono</label>
                                    <input type="text" id="inst-phone" required class="input-clean">
                                </div>
                                <div class="flex gap-2 pt-2">
                                    <button type="submit" class="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl text-xs transition">Guardar</button>
                                    <button type="button" onclick="logic.clearInstForm()" class="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold">Limpiar</button>
                                </div>
                            </form>
                        </div>
                        <div class="lg:col-span-2 card-elevated rounded-2xl p-6">
                            <h3 class="font-bold text-slate-900 mb-4">Directorio de Instituciones</h3>
                            <div class="overflow-x-auto">
                                <table class="w-full text-left text-sm">
                                    <thead>
                                        <tr class="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400">
                                            <th class="pb-3">Nombre</th>
                                            <th class="pb-3">NIT</th>
                                            <th class="pb-3">Contacto</th>
                                            <th class="pb-3 text-right">Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody class="divide-y divide-slate-100">
                                        ${insts.map(i => `
                                            <tr>
                                                <td class="py-3.5 font-semibold text-slate-800">${security.escapeHtml(i.name)}<span class="block text-xs font-normal text-slate-400">${security.escapeHtml(i.address)}</span></td>
                                                <td class="py-3.5 font-mono text-xs text-slate-600">${security.escapeHtml(i.nit)}</td>
                                                <td class="py-3.5 text-xs text-slate-600">${security.escapeHtml(i.phone)}</td>
                                                <td class="py-3.5 text-right">
                                                    <button onclick="logic.editInstitution('${i.id}')" class="text-xs font-semibold text-brand-600 hover:underline">Editar</button>
                                                </td>
                                            </tr>`).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>`;
            },

            renderUsers(container) {
                const role = auth.currentUser.role;

                if (role === 'admin') {
                    const insts = db.get('institutions');
                    const rectors = db.get('users').filter(u => u.role === 'rector');
                    container.innerHTML = `
                        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            <div class="card-elevated rounded-2xl p-6 h-fit">
                                <h3 class="font-bold text-slate-900 mb-1">Asignar Rector</h3>
                                <p class="text-xs text-slate-500 mb-4">Se enviará enlace de activación segura al correo del rector.</p>
                                <form onsubmit="logic.saveUser(event, 'rector')" class="space-y-3.5">
                                    <input type="hidden" id="usr-id">
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Institución</label>
                                        <select id="usr-inst" required class="input-clean">
                                            <option value="">Seleccione...</option>
                                            ${insts.map(i => `<option value="${i.id}">${security.escapeHtml(i.name)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Nombre Completo</label>
                                        <input type="text" id="usr-name" required class="input-clean">
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Correo Institucional</label>
                                        <input type="email" id="usr-email" required class="input-clean">
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Foto de Perfil (Opcional)</label>
                                        <input type="file" id="usr-avatar" accept="image/png,image/jpeg,image/webp" class="text-xs text-slate-500">
                                    </div>
                                    <div class="flex gap-2 pt-2">
                                        <button type="submit" id="btn-save-usr" class="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl text-xs transition">Guardar Rector</button>
                                        <button type="button" onclick="logic.clearUserForm()" class="px-3 py-2.5 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700">Limpiar</button>
                                    </div>
                                </form>
                            </div>
                            <div class="lg:col-span-2 card-elevated rounded-2xl p-6">
                                <h3 class="font-bold text-slate-900 mb-4">Rectores Activos</h3>
                                <div class="overflow-x-auto">
                                    <table class="w-full text-left text-sm">
                                        <thead>
                                            <tr class="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400">
                                                <th class="pb-3">Rector</th>
                                                <th class="pb-3">Institución</th>
                                                <th class="pb-3 text-right">Acciones</th>
                                            </tr>
                                        </thead>
                                        <tbody class="divide-y divide-slate-100">
                                            ${rectors.map(r => {
                                                const inst = insts.find(i => String(i.id) === String(r.instId));
                                                return `
                                                    <tr>
                                                        <td class="py-3.5 flex items-center gap-3">
                                                            <img src="${security.safeUrl(r.avatar, security.defaultAvatar(r.name))}" class="w-8 h-8 rounded-lg object-cover">
                                                            <div>
                                                                <p class="font-semibold text-slate-800">${security.escapeHtml(r.name)}</p>
                                                                <p class="text-xs text-slate-400">${security.escapeHtml(r.email)}</p>
                                                            </div>
                                                        </td>
                                                        <td class="py-3.5 text-xs font-medium text-slate-600">${security.escapeHtml(inst?.name || 'N/A')}</td>
                                                        <td class="py-3.5 text-right space-x-2">
                                                            <button onclick="logic.editUser('${r.id}')" class="text-xs font-semibold text-brand-600 hover:underline">Editar</button>
                                                            <button onclick="logic.deleteUser('${r.id}')" class="text-xs font-semibold text-red-500 hover:underline">Eliminar</button>
                                                        </td>
                                                    </tr>`;
                                            }).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>`;
                    return;
                }

                if (role === 'rector') {
                    const staff = db.get('users').filter(u => u.role === 'coordinador' || u.role === 'profesor');
                    container.innerHTML = `
                        <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            <div class="card-elevated rounded-2xl p-6 h-fit">
                                <h3 class="font-bold text-slate-900 mb-4">Registrar Personal</h3>
                                <form onsubmit="logic.saveUser(event, 'staff')" class="space-y-3.5">
                                    <input type="hidden" id="usr-id">
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Rol</label>
                                        <select id="usr-role" onchange="logic.toggleCoordPermsBox()" required class="input-clean">
                                            <option value="profesor">Profesor / Docente</option>
                                            <option value="coordinador">Coordinador Académico</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Nombre Completo</label>
                                        <input type="text" id="usr-name" required class="input-clean">
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Correo Institucional</label>
                                        <input type="email" id="usr-email" required class="input-clean">
                                    </div>
                                    <div id="coord-perms-box" class="hidden p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                                        <p class="text-[11px] font-bold uppercase text-slate-600">Matriz de Permisos por Módulo</p>
                                        <div class="overflow-x-auto">
                                            <table class="w-full text-[11px]">
                                                <thead>
                                                    <tr class="text-slate-400 border-b border-slate-200">
                                                        <th class="text-left py-1">Módulo</th>
                                                        <th class="text-center py-1">Ver</th>
                                                        <th class="text-center py-1">Crear</th>
                                                        <th class="text-center py-1">Editar</th>
                                                        <th class="text-center py-1">Borrar</th>
                                                    </tr>
                                                </thead>
                                                <tbody class="divide-y divide-slate-200/70">
                                                    ${MODULE_CATALOG.map(m => `
                                                        <tr>
                                                            <td class="py-1.5 font-medium text-slate-700">${security.escapeHtml(m.name)}</td>
                                                            <td class="text-center"><input type="checkbox" id="perm-${m.key}-view" ${m.key === 'chat_messages' ? 'checked' : ''} class="rounded text-brand-600"></td>
                                                            <td class="text-center"><input type="checkbox" id="perm-${m.key}-create" class="rounded text-brand-600"></td>
                                                            <td class="text-center"><input type="checkbox" id="perm-${m.key}-update" class="rounded text-brand-600"></td>
                                                            <td class="text-center"><input type="checkbox" id="perm-${m.key}-delete" class="rounded text-brand-600"></td>
                                                        </tr>
                                                    `).join('')}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                    <div>
                                        <label class="block text-xs font-semibold text-slate-700 mb-1">Foto de Perfil</label>
                                        <input type="file" id="usr-avatar" accept="image/png,image/jpeg,image/webp" class="text-xs text-slate-500">
                                    </div>
                                    <div class="flex gap-2 pt-2">
                                        <button type="submit" id="btn-save-usr" class="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl text-xs transition">Guardar Usuario</button>
                                        <button type="button" onclick="logic.clearUserForm()" class="px-3 py-2.5 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700">Limpiar</button>
                                    </div>
                                </form>
                            </div>
                            <div class="lg:col-span-2 card-elevated rounded-2xl p-6">
                                <h3 class="font-bold text-slate-900 mb-4">Equipo Institucional</h3>
                                <div class="overflow-x-auto">
                                    <table class="w-full text-left text-sm">
                                        <thead>
                                            <tr class="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400">
                                                <th class="pb-3">Usuario</th>
                                                <th class="pb-3">Rol</th>
                                                <th class="pb-3">Permisos Activos</th>
                                                <th class="pb-3 text-right">Acciones</th>
                                            </tr>
                                        </thead>
                                        <tbody class="divide-y divide-slate-100">
                                            ${staff.map(s => {
                                                let permBadges = '<span class="text-xs text-slate-400">Acceso docente</span>';
                                                if (s.role === 'coordinador') {
                                                    const uPerms = db.get('coordinatorPermissions').filter(p => String(p.coordinatorUserId) === String(s.id) && p.canView);
                                                    permBadges = uPerms.length
                                                        ? uPerms.map(p => `<span class="px-1.5 py-0.5 bg-brand-50 text-brand-700 rounded text-[10px] font-semibold mr-1">${security.escapeHtml(p.moduleKey)}</span>`).join('')
                                                        : '<span class="text-xs text-amber-600">Sin módulos asignados</span>';
                                                }
                                                return `
                                                    <tr>
                                                        <td class="py-3.5 flex items-center gap-3">
                                                            <img src="${security.safeUrl(s.avatar, security.defaultAvatar(s.name))}" class="w-8 h-8 rounded-lg object-cover">
                                                            <div>
                                                                <p class="font-semibold text-slate-800">${security.escapeHtml(s.name)}</p>
                                                                <p class="text-xs text-slate-400">${security.escapeHtml(s.email)}</p>
                                                            </div>
                                                        </td>
                                                        <td class="py-3.5 capitalize text-xs font-semibold text-slate-700">${security.escapeHtml(s.role)}</td>
                                                        <td class="py-3.5">${permBadges}</td>
                                                        <td class="py-3.5 text-right space-x-2">
                                                            <button onclick="logic.editUser('${s.id}')" class="text-xs font-semibold text-brand-600 hover:underline">Editar</button>
                                                            <button onclick="logic.deleteUser('${s.id}')" class="text-xs font-semibold text-red-500 hover:underline">Eliminar</button>
                                                        </td>
                                                    </tr>`;
                                            }).join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>`;
                }
            },

            renderStudents(container) {
                const students = db.get('users').filter(u => u.role === 'estudiante');
                const canCreate = auth.can('students', 'create');
                const canUpdate = auth.can('students', 'update');
                const canDelete = auth.can('students', 'delete');

                container.innerHTML = `
                    <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                        <div class="relative w-full sm:w-80">
                            <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-3"></i>
                            <input type="text" id="search-student" onkeyup="logic.filterStudents()" placeholder="Buscar por nombre o documento..." class="input-clean pl-10">
                        </div>
                        ${canCreate ? `<button onclick="logic.showStudentForm()" class="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition shadow-xs">
                            <i data-lucide="user-plus" class="w-4 h-4"></i> Nuevo Estudiante
                        </button>` : ''}
                    </div>
                    <div id="student-form-container" class="hidden mb-6"></div>
                    <div class="card-elevated rounded-2xl overflow-hidden">
                        <div class="overflow-x-auto">
                            <table class="w-full text-left text-sm">
                                <thead class="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                                    <tr>
                                        <th class="px-5 py-3.5">Estudiante</th>
                                        <th class="px-5 py-3.5">Documento</th>
                                        <th class="px-5 py-3.5">Sede / Horario</th>
                                        <th class="px-5 py-3.5 text-right">Gestión</th>
                                    </tr>
                                </thead>
                                <tbody id="students-table-body" class="divide-y divide-slate-100">
                                    ${students.length === 0 ? `<tr><td colspan="4" class="p-8 text-center text-slate-400">No hay estudiantes registrados.</td></tr>` : students.map(s => `
                                        <tr class="student-row hover:bg-slate-50/80 transition" data-search="${security.escapeHtml((s.name + ' ' + (s.lastName || '') + ' ' + (s.document || '')).toLowerCase())}">
                                            <td class="px-5 py-3.5 flex items-center gap-3">
                                                <img src="${security.safeUrl(s.avatar, security.defaultAvatar(s.name))}" class="w-9 h-9 rounded-lg object-cover border border-slate-200">
                                                <div>
                                                    <p class="font-semibold text-slate-800">${security.escapeHtml(s.name)} ${security.escapeHtml(s.lastName || '')}</p>
                                                    <p class="text-xs text-slate-400">${security.escapeHtml(s.email)}</p>
                                                </div>
                                            </td>
                                            <td class="px-5 py-3.5 font-mono text-xs text-slate-600">${security.escapeHtml(s.docType || 'CC')} ${security.escapeHtml(s.document || '')}</td>
                                            <td class="px-5 py-3.5 text-xs text-slate-600">${security.escapeHtml(s.sede || 'N/A')} • ${security.escapeHtml(s.horario || 'N/A')}</td>
                                            <td class="px-5 py-3.5 text-right space-x-2">
                                                <button onclick="logic.openStudentProfile('${s.id}')" class="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold transition">Ficha 360°</button>
                                                ${canUpdate ? `<button onclick="logic.showStudentForm('${s.id}')" class="text-xs font-semibold text-slate-600 hover:text-brand-600">Editar</button>` : ''}
                                                ${canDelete ? `<button onclick="logic.deleteUser('${s.id}')" class="text-xs font-semibold text-red-500 hover:underline">Eliminar</button>` : ''}
                                            </td>
                                        </tr>`).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>`;
            },

            renderPrograms(container) {
                const progs = db.get('programs');
                const isRector = auth.currentUser.role === 'rector';
                container.innerHTML = `
                    <div class="flex justify-between items-center mb-6">
                        <p class="text-xs text-slate-500">Total: <strong>${progs.length}</strong> programas configurados</p>
                        ${isRector ? `<button onclick="logic.showProgramForm()" class="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition">
                            <i data-lucide="plus" class="w-4 h-4"></i> Crear Programa
                        </button>` : ''}
                    </div>
                    <div id="program-form-container" class="hidden mb-6"></div>
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        ${progs.length === 0 ? `<div class="col-span-full card-elevated rounded-2xl p-8 text-center text-slate-400 text-sm">No hay programas registrados.</div>` : progs.map(p => {
                            const today = new Date().toISOString().split('T')[0];
                            const closed = p.fechaCierre && today > p.fechaCierre;
                            return `
                                <div class="card-elevated rounded-2xl p-5 flex flex-col justify-between">
                                    <div>
                                        <div class="flex justify-between items-start gap-2 mb-3">
                                            <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${closed ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}">${closed ? 'Cerrado' : 'Activo'}</span>
                                            ${isRector ? `<div class="space-x-2">
                                                <button onclick="logic.editProgram('${p.id}')" class="text-xs text-slate-500 hover:text-brand-600 font-semibold">Editar</button>
                                                <button onclick="logic.deleteProgram('${p.id}')" class="text-xs text-red-500 font-semibold">Borrar</button>
                                            </div>` : ''}
                                        </div>
                                        <h4 class="font-bold text-slate-900 text-base">${security.escapeHtml(p.name)}</h4>
                                        <div class="mt-3 flex flex-wrap gap-1.5">
                                            ${(p.modules || []).map(m => `<span class="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md text-[11px] font-medium">${security.escapeHtml(m)}</span>`).join('')}
                                        </div>
                                    </div>
                                    <div class="mt-5 pt-4 border-t border-slate-100">
                                        <label class="block text-[11px] font-semibold text-slate-500 mb-1">Fecha límite de calificaciones</label>
                                        <input type="date" value="${security.escapeHtml(p.fechaCierre || '')}" ${!isRector ? 'disabled' : `onchange="logic.updateProgramDate('${p.id}', this.value)"`} class="input-clean text-xs py-1.5">
                                    </div>
                                </div>`;
                        }).join('')}
                    </div>`;
            },

            renderAssignments(container) {
                const assigns = db.get('assignments');
                const canCreate = auth.can('assignments', 'create');
                const canUpdate = auth.can('assignments', 'update');
                const canDelete = auth.can('assignments', 'delete');

                container.innerHTML = `
                    <div class="flex justify-between items-center mb-6">
                        <p class="text-xs text-slate-500">Grupos académicos activos: <strong>${assigns.length}</strong></p>
                        ${canCreate ? `<button onclick="logic.showAssignForm()" class="bg-brand-600 hover:bg-brand-700 text-white px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition">
                            <i data-lucide="plus" class="w-4 h-4"></i> Nueva Asignación
                        </button>` : ''}
                    </div>
                    <div id="assign-form-container" class="hidden mb-6"></div>
                    <div class="card-elevated rounded-2xl overflow-hidden">
                        <div class="overflow-x-auto">
                            <table class="w-full text-left text-sm">
                                <thead class="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                                    <tr>
                                        <th class="px-5 py-3.5">Programa</th>
                                        <th class="px-5 py-3.5">Salón</th>
                                        <th class="px-5 py-3.5">Docente</th>
                                        <th class="px-5 py-3.5">Estudiantes</th>
                                        ${(canUpdate || canDelete) ? '<th class="px-5 py-3.5 text-right">Acciones</th>' : ''}
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-100">
                                    ${assigns.length === 0 ? `<tr><td colspan="5" class="p-8 text-center text-slate-400">No hay asignaciones creadas.</td></tr>` : assigns.map(a => {
                                        const prog = db.get('programs').find(p => String(p.id) === String(a.programId));
                                        const teacher = db.get('users').find(u => String(u.id) === String(a.teacherId));
                                        return `
                                            <tr>
                                                <td class="px-5 py-3.5 font-semibold text-slate-800">${security.escapeHtml(prog?.name || 'N/A')}</td>
                                                <td class="px-5 py-3.5"><span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold">${security.escapeHtml(a.salon)}</span></td>
                                                <td class="px-5 py-3.5 text-slate-600">${security.escapeHtml(teacher?.name || 'Sin docente')}</td>
                                                <td class="px-5 py-3.5 text-xs font-semibold text-brand-700">${(a.studentIds || []).length} inscritos</td>
                                                ${(canUpdate || canDelete) ? `<td class="px-5 py-3.5 text-right space-x-2">
                                                    ${canUpdate ? `<button onclick="logic.editAssignment('${a.id}')" class="text-xs font-semibold text-brand-600 hover:underline">Editar</button>` : ''}
                                                    ${canDelete ? `<button onclick="logic.deleteAssignment('${a.id}')" class="text-xs font-semibold text-red-500 hover:underline">Borrar</button>` : ''}
                                                </td>` : ''}
                                            </tr>`;
                                    }).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>`;
            },

            renderAccounting(container) {
                const acc = db.get('accounting');
                const ingresos = acc.filter(a => a.type === 'ingreso').reduce((s, a) => s + Number(a.amount), 0);
                const egresos = acc.filter(a => a.type === 'egreso').reduce((s, a) => s + Number(a.amount), 0);
                const canCreate = auth.can('accounting', 'create');
                const canUpdate = auth.can('accounting', 'update');
                const canDelete = auth.can('accounting', 'delete');

                container.innerHTML = `
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-5 mb-6">
                        ${this.statCard('Total Ingresos', '$' + ingresos.toLocaleString('es-CO'), 'trending-up', 'emerald')}
                        ${this.statCard('Total Egresos', '$' + egresos.toLocaleString('es-CO'), 'trending-down', 'amber')}
                        ${this.statCard('Saldo Neto', '$' + (ingresos - egresos).toLocaleString('es-CO'), 'wallet', 'blue')}
                    </div>
                    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        ${canCreate ? `
                        <div class="card-elevated rounded-2xl p-6 h-fit">
                            <h3 class="font-bold text-slate-900 mb-4">Registrar Movimiento</h3>
                            <form onsubmit="logic.saveAccounting(event)" class="space-y-3.5">
                                <input type="hidden" id="acc-id">
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Tipo</label>
                                    <select id="acc-type" required class="input-clean">
                                        <option value="ingreso">Ingreso (+)</option>
                                        <option value="egreso">Egreso (-)</option>
                                    </select>
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Concepto</label>
                                    <input type="text" id="acc-concept" required placeholder="Ej: Pago de servicios, Matrícula..." class="input-clean">
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-700 mb-1">Monto (COP)</label>
                                    <input type="number" id="acc-amount" min="1" required class="input-clean">
                                </div>
                                <div class="flex gap-2 pt-2">
                                    <button type="submit" class="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl text-xs transition">Guardar</button>
                                    <button type="button" onclick="logic.clearAccountingForm()" class="px-3 py-2.5 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700">Limpiar</button>
                                </div>
                            </form>
                        </div>` : ''}
                        <div class="${canCreate ? 'lg:col-span-2' : 'lg:col-span-3'} card-elevated rounded-2xl p-6">
                            <h3 class="font-bold text-slate-900 mb-4">Libro Diario</h3>
                            <div class="overflow-x-auto">
                                <table class="w-full text-left text-sm">
                                    <thead>
                                        <tr class="border-b border-slate-200 text-xs font-semibold uppercase text-slate-400">
                                            <th class="pb-3">Fecha</th>
                                            <th class="pb-3">Concepto</th>
                                            <th class="pb-3">Monto</th>
                                            <th class="pb-3 text-right">Acciones</th>
                                        </tr>
                                    </thead>
                                    <tbody class="divide-y divide-slate-100">
                                        ${acc.slice().reverse().map(a => `
                                            <tr>
                                                <td class="py-3 text-xs text-slate-500">${security.escapeHtml(a.date)}</td>
                                                <td class="py-3 font-medium text-slate-800">${security.escapeHtml(a.concept)} ${a.ref ? `<span class="text-[11px] font-mono text-slate-400">(${security.escapeHtml(a.ref)})</span>` : ''}</td>
                                                <td class="py-3 font-bold ${a.type === 'ingreso' ? 'text-emerald-600' : 'text-red-500'}">${a.type === 'ingreso' ? '+' : '-'}$${Number(a.amount).toLocaleString('es-CO')}</td>
                                                <td class="py-3 text-right space-x-2">
                                                    ${!a.studentId && canUpdate ? `<button onclick="logic.editAccounting('${a.id}')" class="text-xs font-semibold text-brand-600 hover:underline">Editar</button>` : ''}
                                                    ${!a.studentId && canDelete ? `<button onclick="logic.deleteAccounting('${a.id}')" class="text-xs font-semibold text-red-500 hover:underline">Borrar</button>` : ''}
                                                    ${a.studentId ? `<span class="text-[11px] text-slate-400 italic">Autogenerado</span>` : ''}
                                                </td>
                                            </tr>`).join('')}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>`;
            },

            renderTutors(container) {
                const teachers = db.get('users').filter(u => u.role === 'profesor');
                container.innerHTML = `
                    <div class="flex justify-between items-center mb-6">
                        <p class="text-xs text-slate-500">Estado de presencia en tiempo real del cuerpo docente</p>
                    </div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        ${teachers.map(t => `
                            <div class="card-elevated rounded-2xl p-5 flex items-center justify-between">
                                <div class="flex items-center gap-3.5 min-w-0">
                                    <div class="relative shrink-0">
                                        <img src="${security.safeUrl(t.avatar, security.defaultAvatar(t.name))}" class="w-11 h-11 rounded-xl object-cover">
                                        <span class="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${t.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
                                    </div>
                                    <div class="min-w-0">
                                        <p class="font-bold text-slate-800 text-sm truncate">${security.escapeHtml(t.name)}</p>
                                        <p class="text-xs text-slate-400 truncate">${security.escapeHtml(t.email)}</p>
                                        <span class="inline-block mt-1 text-[11px] font-semibold ${t.isOnline ? 'text-emerald-600' : 'text-slate-400'}">${t.isOnline ? 'En línea ahora' : 'Desconectado'}</span>
                                    </div>
                                </div>
                                ${auth.can('chat_messages', 'create') ? `<button onclick="ui.navigate('chat'); setTimeout(() => chat.selectContact('${t.id}'), 60)" class="p-2.5 rounded-xl bg-slate-100 hover:bg-brand-600 text-slate-600 hover:text-white transition" title="Enviar mensaje">
                                    <i data-lucide="message-square" class="w-4 h-4"></i>
                                </button>` : ''}
                            </div>`).join('')}
                    </div>`;
            },

            renderChat(container) {
                const me = auth.currentUser;
                const contacts = db.get('users').filter(u => String(u.id) !== String(me.id) && u.role !== 'estudiante');

                container.innerHTML = `
                    <div class="card-elevated rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-3 h-[calc(100vh-11rem)]">
                        <div class="border-r border-slate-200 flex flex-col bg-slate-50/50">
                            <div class="p-4 border-b border-slate-200 bg-white">
                                <h3 class="font-bold text-slate-800 text-sm">Contactos Disponibles</h3>
                            </div>
                            <div class="flex-1 overflow-y-auto p-2 space-y-1 custom-scroll">
                                ${contacts.map(c => `
                                    <button onclick="chat.selectContact('${c.id}')" data-id="${c.id}" class="chat-contact-btn w-full p-3 rounded-xl border border-transparent hover:bg-white flex items-center gap-3 text-left transition">
                                        <div class="relative shrink-0">
                                            <img src="${security.safeUrl(c.avatar, security.defaultAvatar(c.name))}" class="w-9 h-9 rounded-lg object-cover">
                                            <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${c.isOnline ? 'bg-emerald-500' : 'bg-slate-300'}"></span>
                                        </div>
                                        <div class="min-w-0 flex-1">
                                            <p class="text-xs font-bold text-slate-800 truncate">${security.escapeHtml(c.name)}</p>
                                            <p class="text-[11px] text-slate-400 capitalize">${security.escapeHtml(c.role)}</p>
                                        </div>
                                    </button>`).join('')}
                            </div>
                        </div>
                        <div class="md:col-span-2 flex flex-col bg-slate-50/30">
                            <div id="chat-active-header" class="h-16 px-5 border-b border-slate-200 bg-white flex items-center">
                                <span class="text-xs text-slate-400">Selecciona un usuario para chatear</span>
                            </div>
                            <div id="chat-messages-box" class="flex-1 p-5 overflow-y-auto custom-scroll"></div>
                            <form id="chat-form-box" onsubmit="chat.sendMessage(event)" class="hidden p-3.5 bg-white border-t border-slate-200 flex gap-2">
                                <input type="text" id="chat-input" required placeholder="Escribe un mensaje..." class="input-clean">
                                <button type="submit" class="px-5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition">
                                    <span>Enviar</span>
                                    <i data-lucide="send" class="w-3.5 h-3.5"></i>
                                </button>
                            </form>
                        </div>
                    </div>`;
                setTimeout(() => chat.renderChatWindow(), 30);
            },

            renderGrades(container) {
                const assigns = db.get('assignments').filter(a => String(a.teacherId) === String(auth.currentUser.id));
                container.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6 mb-6">
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1.5">Seleccionar Grupo</label>
                                <select id="grade-assign-select" onchange="logic.loadGradeModules()" class="input-clean">
                                    <option value="">Seleccione un curso...</option>
                                    ${assigns.map(a => {
                                        const prog = db.get('programs').find(p => String(p.id) === String(a.programId));
                                        return `<option value="${a.id}">${security.escapeHtml(prog?.name || '')} - Salón ${security.escapeHtml(a.salon)}</option>`;
                                    }).join('')}
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1.5">Módulo Académico</label>
                                <select id="grade-module-select" onchange="logic.loadGradeStudents()" class="input-clean">
                                    <option value="">Primero seleccione el grupo...</option>
                                </select>
                            </div>
                        </div>
                    </div>
                    <div id="grades-list-box"></div>`;
            },

            renderAttendance(container) {
                const assigns = db.get('assignments').filter(a => String(a.teacherId) === String(auth.currentUser.id));
                const todayStr = new Date().toISOString().split('T')[0];
                container.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6 mb-6">
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1.5">Grupo Asignado</label>
                                <select id="att-assign-select" onchange="logic.loadAttendanceList()" class="input-clean">
                                    <option value="">Seleccione un grupo...</option>
                                    ${assigns.map(a => {
                                        const prog = db.get('programs').find(p => String(p.id) === String(a.programId));
                                        return `<option value="${a.id}">${security.escapeHtml(prog?.name || '')} - Salón ${security.escapeHtml(a.salon)}</option>`;
                                    }).join('')}
                                </select>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1.5">Fecha de Clase</label>
                                <input type="date" id="att-date" value="${todayStr}" max="${todayStr}" onchange="logic.loadAttendanceList()" class="input-clean">
                            </div>
                        </div>
                    </div>
                    <div id="att-list-box"></div>`;
            },

            renderStudentGrades(container) {
                const grades = db.get('grades').filter(g => String(g.studentId) === String(auth.currentUser.id));
                container.innerHTML = `
                    <div class="card-elevated rounded-2xl overflow-hidden">
                        <div class="overflow-x-auto">
                            <table class="w-full text-left text-sm">
                                <thead class="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                                    <tr>
                                        <th class="px-5 py-3.5">Programa</th>
                                        <th class="px-5 py-3.5">Módulo</th>
                                        <th class="px-5 py-3.5">Nota</th>
                                        <th class="px-5 py-3.5 text-right">Estado</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-100">
                                    ${grades.length === 0 ? `<tr><td colspan="4" class="p-8 text-center text-slate-400">Aún no tienes calificaciones registradas.</td></tr>` : grades.map(g => {
                                        const prog = db.get('programs').find(p => String(p.id) === String(g.programId));
                                        const passed = Number(g.grade) >= 3.0;
                                        return `
                                            <tr>
                                                <td class="px-5 py-3.5 font-semibold text-slate-800">${security.escapeHtml(prog?.name || 'Programa')}</td>
                                                <td class="px-5 py-3.5 text-slate-600">${security.escapeHtml(g.module)}</td>
                                                <td class="px-5 py-3.5 font-extrabold text-slate-900">${security.escapeHtml(g.grade)}</td>
                                                <td class="px-5 py-3.5 text-right"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${passed ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}">${passed ? 'Aprobado' : 'Reprobado'}</span></td>
                                            </tr>`;
                                    }).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>`;
            },

            renderStudentPayments(container) {
                const payments = db.get('accounting').filter(a => String(a.studentId) === String(auth.currentUser.id));
                container.innerHTML = `
                    <div class="card-elevated rounded-2xl overflow-hidden">
                        <div class="overflow-x-auto">
                            <table class="w-full text-left text-sm">
                                <thead class="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                                    <tr>
                                        <th class="px-5 py-3.5">Referencia</th>
                                        <th class="px-5 py-3.5">Fecha</th>
                                        <th class="px-5 py-3.5">Concepto</th>
                                        <th class="px-5 py-3.5 text-right">Valor Pagado</th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-100">
                                    ${payments.length === 0 ? `<tr><td colspan="4" class="p-8 text-center text-slate-400">No se registran pagos a tu nombre.</td></tr>` : payments.map(p => `
                                        <tr>
                                            <td class="px-5 py-3.5 font-mono text-xs text-slate-500">${security.escapeHtml(p.ref || 'REC-' + p.id)}</td>
                                            <td class="px-5 py-3.5 text-xs text-slate-500">${security.escapeHtml(p.date)}</td>
                                            <td class="px-5 py-3.5 font-medium text-slate-800">${security.escapeHtml(p.concept)}</td>
                                            <td class="px-5 py-3.5 text-right font-bold text-emerald-600">$${Number(p.amount).toLocaleString('es-CO')}</td>
                                        </tr>`).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>`;
            },

            renderStudentDocs(container) {
                const docs = db.get('docs').filter(d => String(d.studentId) === String(auth.currentUser.id));
                container.innerHTML = `
                    <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        ${docs.length === 0 ? `<div class="col-span-full card-elevated rounded-2xl p-8 text-center text-slate-400 text-sm">No tienes documentos emitidos disponibles.</div>` : docs.map(d => `
                            <div class="card-elevated rounded-2xl p-5 flex flex-col justify-between">
                                <div class="flex items-start gap-3">
                                    <div class="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
                                        <i data-lucide="file-check" class="w-5 h-5"></i>
                                    </div>
                                    <div>
                                        <h4 class="font-bold text-slate-900 text-sm">${security.escapeHtml(d.name)}</h4>
                                        <p class="text-xs text-slate-400 mt-0.5">Emitido: ${security.escapeHtml(d.date)}</p>
                                    </div>
                                </div>
                                <button onclick="logic.downloadMockDoc('${d.id}')" class="mt-4 w-full py-2 rounded-xl bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold transition flex items-center justify-center gap-2">
                                    <i data-lucide="download" class="w-3.5 h-3.5"></i> Descargar Archivo Seguro
                                </button>
                            </div>`).join('')}
                    </div>`;
            },

            renderProfile(container) {
                const u = auth.currentUser;
                container.innerHTML = `
                    <div class="max-w-xl mx-auto card-elevated rounded-2xl p-6 sm:p-8">
                        <div class="flex items-center gap-4 mb-6 pb-6 border-b border-slate-100">
                            <img src="${security.safeUrl(u.avatar, security.defaultAvatar(u.name))}" class="w-16 h-16 rounded-2xl object-cover border border-slate-200">
                            <div>
                                <h3 class="font-bold text-lg text-slate-900">${security.escapeHtml(u.name)} ${security.escapeHtml(u.lastName || '')}</h3>
                                <p class="text-xs text-slate-500 capitalize">${security.escapeHtml(u.role)} • ${security.escapeHtml(u.email)}</p>
                            </div>
                        </div>
                        <form onsubmit="logic.updateProfile(event)" class="space-y-4">
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1">Nombre</label>
                                <input type="text" id="prof-name" value="${security.escapeHtml(u.name)}" required class="input-clean">
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-700 mb-1">Actualizar Foto de Perfil</label>
                                <input type="file" id="prof-avatar" accept="image/png,image/jpeg,image/webp" class="text-xs text-slate-500">
                            </div>
                            <div class="pt-3 border-t border-slate-100">
                                <p class="text-xs font-bold text-slate-700 mb-2">Seguridad y Cambio de Contraseña</p>
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label class="block text-[11px] font-semibold text-slate-500 mb-1">Nueva Contraseña</label>
                                        <input type="password" id="prof-pass" minlength="8" placeholder="Mínimo 8 caracteres" class="input-clean">
                                    </div>
                                    <div>
                                        <label class="block text-[11px] font-semibold text-slate-500 mb-1">Confirmar Contraseña</label>
                                        <input type="password" id="prof-pass-confirm" minlength="8" placeholder="Repetir contraseña" class="input-clean">
                                    </div>
                                </div>
                            </div>
                            <button type="submit" class="w-full bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl text-xs transition">Guardar Cambios</button>
                        </form>
                    </div>`;
            }
        };

        // LÓGICA DE NEGOCIO Y ACCIONES CRUD CON SUPABASE
        const logic = {
            uploadAvatarToPrivateStorage(file, userIdHint = null) {
                return new Promise(async (resolve, reject) => {
                    if (!file) return resolve(null);
                    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
                    if (!allowedTypes.includes(file.type)) {
                        return reject(new Error('Solo se permiten imágenes JPG, PNG o WEBP.'));
                    }
                    if (file.size > 2 * 1024 * 1024) {
                        return reject(new Error('La imagen no puede superar 2 MB.'));
                    }
                    try {
                        const ext = file.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
                        const authUid = auth.currentUser?.authUserId || userIdHint || 'anon';
                        const path = `avatars/${authUid}/${Date.now()}.${ext}`;
                        const { error: upErr } = await supabaseClient.storage.from('integra-files').upload(path, file, { upsert: true });
                        if (upErr) throw upErr;
                        resolve(path);
                    } catch (e) {
                        reject(e);
                    }
                });
            },

            async saveInstitution(e) {
                e.preventDefault();
                const id = document.getElementById('inst-id').value;
                const payload = {
                    name: document.getElementById('inst-name').value.trim(),
                    nit: document.getElementById('inst-nit').value.trim(),
                    address: document.getElementById('inst-addr').value.trim(),
                    phone: document.getElementById('inst-phone').value.trim()
                };
                try {
                    if (id) await db.updateRecord('institutions', id, payload);
                    else await db.insertRecord('institutions', { id: Date.now(), ...payload });
                    ui.renderInstitutions(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            editInstitution(id) {
                const i = db.get('institutions').find(x => String(x.id) === String(id));
                if (!i) return;
                document.getElementById('inst-id').value = i.id;
                document.getElementById('inst-name').value = i.name;
                document.getElementById('inst-nit').value = i.nit;
                document.getElementById('inst-addr').value = i.address;
                document.getElementById('inst-phone').value = i.phone;
            },
            clearInstForm() {
                ['inst-id', 'inst-name', 'inst-nit', 'inst-addr', 'inst-phone'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.value = '';
                });
            },

            toggleCoordPermsBox() {
                const role = document.getElementById('usr-role')?.value;
                document.getElementById('coord-perms-box')?.classList.toggle('hidden', role !== 'coordinador');
            },

            collectCoordinatorPermissionsMatrix() {
                return MODULE_CATALOG.map(m => ({
                    module_key: m.key,
                    can_view: !!document.getElementById(`perm-${m.key}-view`)?.checked,
                    can_create: !!document.getElementById(`perm-${m.key}-create`)?.checked,
                    can_update: !!document.getElementById(`perm-${m.key}-update`)?.checked,
                    can_delete: !!document.getElementById(`perm-${m.key}-delete`)?.checked
                }));
            },

            async saveUser(e, mode) {
                e.preventDefault();
                const btn = document.getElementById('btn-save-usr');
                if (btn) btn.disabled = true;

                try {
                    const id = document.getElementById('usr-id').value;
                    const name = document.getElementById('usr-name').value.trim();
                    const email = document.getElementById('usr-email').value.trim().toLowerCase();
                    const file = document.getElementById('usr-avatar').files[0];

                    const targetRole = mode === 'rector' ? 'rector' : document.getElementById('usr-role').value;
                    const instId = mode === 'rector' ? Number(document.getElementById('usr-inst').value) : Number(auth.currentUser.instId);
                    const modulePerms = targetRole === 'coordinador' ? this.collectCoordinatorPermissionsMatrix() : null;

                    if (id) {
                        const existing = db.get('users').find(u => String(u.id) === String(id));
                        const avatarPath = file ? await this.uploadAvatarToPrivateStorage(file, existing?.authUserId) : undefined;
                        const updatePayload = {
                            name,
                            email,
                            ...(avatarPath ? { avatar: avatarPath } : {})
                        };
                        await db.updateRecord('users', id, updatePayload);

                        if (targetRole === 'coordinador' && auth.currentUser.role === 'rector') {
                            const { error: permErr } = await supabaseClient.rpc('save_coordinator_permissions', {
                                p_coordinator_user_id: Number(id),
                                p_module_perms: modulePerms
                            });
                            if (permErr) throw permErr;
                        }
                    } else {
                        const avatarPath = file ? await this.uploadAvatarToPrivateStorage(file) : null;
                        const { error: rpcErr } = await supabaseClient.rpc('create_integra_user', {
                            p_inst_id: instId,
                            p_role: targetRole,
                            p_name: name,
                            p_email: email,
                            p_avatar: avatarPath,
                            p_module_perms: modulePerms
                        });
                        if (rpcErr) throw rpcErr;

                        const redirectUrl = window.location.origin + window.location.pathname;
                        await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl }).catch(() => {});
                        ui.showModal('Usuario Creado', `<p>El usuario <strong>${security.escapeHtml(name)}</strong> ha sido registrado. Se envió un correo de activación a <strong>${security.escapeHtml(email)}</strong> para que establezca su contraseña.</p>`);
                    }

                    await db.hydrateForCurrentUser();
                    ui.renderUsers(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                } finally {
                    if (btn) btn.disabled = false;
                }
            },

            editUser(id) {
                const u = db.get('users').find(x => String(x.id) === String(id));
                if (!u) return;
                document.getElementById('usr-id').value = u.id;
                document.getElementById('usr-name').value = u.name;
                document.getElementById('usr-email').value = u.email;
                if (document.getElementById('usr-inst')) document.getElementById('usr-inst').value = u.instId;
                if (document.getElementById('usr-role')) {
                    document.getElementById('usr-role').value = u.role;
                    this.toggleCoordPermsBox();
                    if (u.role === 'coordinador') {
                        const perms = db.get('coordinatorPermissions').filter(p => String(p.coordinatorUserId) === String(u.id));
                        MODULE_CATALOG.forEach(m => {
                            const row = perms.find(p => p.moduleKey === m.key);
                            const vEl = document.getElementById(`perm-${m.key}-view`);
                            const cEl = document.getElementById(`perm-${m.key}-create`);
                            const uEl = document.getElementById(`perm-${m.key}-update`);
                            const dEl = document.getElementById(`perm-${m.key}-delete`);
                            if (vEl) vEl.checked = !!row?.canView;
                            if (cEl) cEl.checked = !!row?.canCreate;
                            if (uEl) uEl.checked = !!row?.canUpdate;
                            if (dEl) dEl.checked = !!row?.canDelete;
                        });
                    }
                }
            },

            clearUserForm() {
                ['usr-id', 'usr-name', 'usr-email', 'usr-avatar'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.value = '';
                });
            },

            deleteUser(id) {
                ui.showModal('Confirmar Eliminación', '<p>¿Deseas eliminar este usuario del sistema? Esta acción revocará su acceso de forma permanente.</p>', [
                    { text: 'Cancelar', class: 'bg-slate-100 text-slate-700', onclick: 'ui.closeModal()' },
                    { text: 'Eliminar', class: 'bg-red-600 text-white', onclick: `logic.confirmDeleteUser('${id}')` }
                ]);
            },
            async confirmDeleteUser(id) {
                try {
                    await db.deleteItem('users', id);
                    ui.closeModal();
                    ui.navigate(ui.currentRoute);
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            filterStudents() {
                const q = document.getElementById('search-student').value.toLowerCase();
                document.querySelectorAll('.student-row').forEach(r => {
                    r.classList.toggle('hidden', !r.dataset.search.includes(q));
                });
            },
            showStudentForm(id = null) {
                const box = document.getElementById('student-form-container');
                const s = id ? db.get('users').find(x => String(x.id) === String(id)) : null;
                const progs = db.get('programs');
                const existingAssign = s ? db.get('assignments').find(a => (a.studentIds || []).some(sid => String(sid) === String(s.id))) : null;

                box.classList.remove('hidden');
                box.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6 border-brand-200">
                        <div class="flex justify-between items-center mb-4">
                            <h3 class="font-bold text-slate-900">${s ? 'Editar Ficha de Estudiante' : 'Matricular Nuevo Estudiante'}</h3>
                            <button onclick="document.getElementById('student-form-container').classList.add('hidden')" class="text-xs text-slate-400 hover:text-slate-700">Cerrar</button>
                        </div>
                        <form onsubmit="logic.saveStudent(event)" class="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <input type="hidden" id="std-id" value="${s ? security.escapeHtml(s.id) : ''}">
                            <div><label class="block text-xs font-semibold mb-1">Nombres *</label><input type="text" id="std-name" value="${s ? security.escapeHtml(s.name) : ''}" required class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Apellidos *</label><input type="text" id="std-last" value="${s ? security.escapeHtml(s.lastName || '') : ''}" required class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Tipo Documento</label><select id="std-doctype" class="input-clean"><option value="CC" ${s?.docType === 'CC' ? 'selected' : ''}>CC</option><option value="TI" ${s?.docType === 'TI' ? 'selected' : ''}>TI</option><option value="CE" ${s?.docType === 'CE' ? 'selected' : ''}>CE</option></select></div>
                            <div><label class="block text-xs font-semibold mb-1">Número Documento *</label><input type="text" id="std-doc" value="${s ? security.escapeHtml(s.document || '') : ''}" required class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Correo Electrónico *</label><input type="email" id="std-email" value="${s ? security.escapeHtml(s.email) : ''}" required class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Celular</label><input type="text" id="std-cel" value="${s ? security.escapeHtml(s.cel || '') : ''}" class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Sede</label><input type="text" id="std-sede" value="${s ? security.escapeHtml(s.sede || 'Principal') : 'Principal'}" class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Horario</label><input type="text" id="std-horario" value="${s ? security.escapeHtml(s.horario || 'Diurno') : 'Diurno'}" class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Periodo</label><input type="text" id="std-periodo" value="${s ? security.escapeHtml(s.periodo || '2026-1') : '2026-1'}" class="input-clean"></div>
                            <div>
                                <label class="block text-xs font-semibold mb-1">Programa Académico</label>
                                <select id="std-prog" class="input-clean">
                                    <option value="">Sin asignar aún...</option>
                                    ${progs.map(p => `<option value="${p.id}" ${existingAssign && String(existingAssign.programId) === String(p.id) ? 'selected' : ''}>${security.escapeHtml(p.name)}</option>`).join('')}
                                </select>
                            </div>
                            <div><label class="block text-xs font-semibold mb-1">Salón / Grupo</label><input type="text" id="std-salon" value="${existingAssign ? security.escapeHtml(existingAssign.salon) : 'Grupo A'}" class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Foto del Estudiante</label><input type="file" id="std-avatar" accept="image/png,image/jpeg,image/webp" class="text-xs text-slate-500 mt-1"></div>
                            <div class="md:col-span-3 flex justify-end gap-2 pt-2">
                                <button type="submit" class="bg-brand-600 hover:bg-brand-700 text-white px-6 py-2.5 rounded-xl text-xs font-semibold transition">Guardar Ficha</button>
                            </div>
                        </form>
                    </div>`;
            },

            async saveStudent(e) {
                e.preventDefault();
                try {
                    const id = document.getElementById('std-id').value;
                    const file = document.getElementById('std-avatar').files[0];
                    const existing = id ? db.get('users').find(x => String(x.id) === String(id)) : null;
                    const avatarPath = file ? await this.uploadAvatarToPrivateStorage(file, existing?.authUserId) : undefined;

                    const name = document.getElementById('std-name').value.trim();
                    const lastName = document.getElementById('std-last').value.trim();
                    const docType = document.getElementById('std-doctype').value;
                    const docNumber = document.getElementById('std-doc').value.trim();
                    const email = document.getElementById('std-email').value.trim().toLowerCase();
                    const cel = document.getElementById('std-cel').value.trim();
                    const sede = document.getElementById('std-sede').value.trim();
                    const horario = document.getElementById('std-horario').value.trim();
                    const periodo = document.getElementById('std-periodo').value.trim();
                    const progId = document.getElementById('std-prog').value;
                    const salon = document.getElementById('std-salon').value.trim() || 'Grupo A';

                    let studentId = id ? Number(id) : null;

                    if (id) {
                        const updatePayload = {
                            name, lastName, docType, document: docNumber, email, cel, sede, horario, periodo,
                            ...(avatarPath ? { avatar: avatarPath } : {})
                        };
                        await db.updateRecord('users', id, updatePayload);
                    } else {
                        const { data: newId, error: rpcErr } = await supabaseClient.rpc('create_integra_user', {
                            p_inst_id: Number(auth.currentUser.instId),
                            p_role: 'estudiante',
                            p_name: name,
                            p_last_name: lastName,
                            p_document: docNumber,
                            p_doc_type: docType,
                            p_email: email,
                            p_cel: cel,
                            p_periodo: periodo,
                            p_sede: sede,
                            p_horario: horario,
                            p_avatar: avatarPath || null
                        });
                        if (rpcErr) throw rpcErr;
                        studentId = Number(newId);

                        const redirectUrl = window.location.origin + window.location.pathname;
                        await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: redirectUrl }).catch(() => {});
                    }

                    if (progId && studentId && (auth.can('assignments', 'update') || auth.can('assignments', 'create'))) {
                        const assign = db.get('assignments').find(a => String(a.programId) === String(progId) && a.salon === salon);
                        if (assign) {
                            const sids = Array.from(new Set([...(assign.studentIds || []), studentId]));
                            await db.updateRecord('assignments', assign.id, { studentIds: sids });
                        } else if (auth.can('assignments', 'create')) {
                            const teacher = db.get('users').find(u => u.role === 'profesor');
                            await db.insertRecord('assignments', {
                                id: Date.now() + 1,
                                instId: auth.currentUser.instId,
                                programId: Number(progId),
                                salon,
                                teacherId: teacher ? teacher.id : null,
                                studentIds: [studentId]
                            });
                        }
                    }

                    await db.hydrateForCurrentUser();
                    ui.renderStudents(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            openStudentProfile(id) {
                const s = db.get('users').find(x => String(x.id) === String(id));
                if (!s) return;
                const payments = db.get('accounting').filter(a => String(a.studentId) === String(s.id));
                const docs = db.get('docs').filter(d => String(d.studentId) === String(s.id));
                const canAcc = auth.can('accounting', 'create');
                const canDocs = auth.can('docs', 'create');

                const html = `
                    <div class="space-y-6">
                        <div class="flex items-center gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200">
                            <img src="${security.safeUrl(s.avatar, security.defaultAvatar(s.name))}" class="w-14 h-14 rounded-xl object-cover">
                            <div>
                                <h4 class="font-bold text-slate-900 text-base">${security.escapeHtml(s.name)} ${security.escapeHtml(s.lastName || '')}</h4>
                                <p class="text-xs text-slate-500">${security.escapeHtml(s.docType || 'CC')} ${security.escapeHtml(s.document || '')} • ${security.escapeHtml(s.email)}</p>
                            </div>
                        </div>

                        ${canAcc ? `
                        <div class="border border-slate-200 rounded-xl p-4">
                            <h5 class="font-bold text-slate-800 text-xs uppercase tracking-wider mb-3">Registrar Pago / Abono</h5>
                            <form onsubmit="logic.saveStudentPaymentProfile(event, '${s.id}')" class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <input type="text" id="sp-concept" placeholder="Concepto (Ej: Cuota 1)" required class="input-clean text-xs">
                                <input type="number" id="sp-amount" placeholder="Monto COP" min="1" required class="input-clean text-xs">
                                <button type="submit" class="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold py-2">Registrar Ingreso</button>
                            </form>
                            <div class="mt-3 space-y-1.5 max-h-32 overflow-y-auto">
                                ${payments.map(p => `<div class="flex justify-between text-xs bg-slate-50 px-3 py-1.5 rounded-lg"><span>${security.escapeHtml(p.date)} - ${security.escapeHtml(p.concept)}</span><span class="font-bold text-emerald-600">$${Number(p.amount).toLocaleString('es-CO')}</span></div>`).join('')}
                            </div>
                        </div>` : ''}

                        ${canDocs ? `
                        <div class="border border-slate-200 rounded-xl p-4">
                            <h5 class="font-bold text-slate-800 text-xs uppercase tracking-wider mb-3">Subir Documento al Bucket Privado (PDF)</h5>
                            <form onsubmit="logic.saveRequiredDoc(event, '${s.id}')" class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <input type="text" id="sd-name" placeholder="Nombre (Ej: Certificado)" required class="input-clean text-xs">
                                <input type="file" id="sd-file" accept=".pdf,application/pdf" required class="text-xs text-slate-500">
                                <button type="submit" class="bg-slate-900 hover:bg-brand-600 text-white rounded-xl text-xs font-semibold py-2">Subir PDF</button>
                            </form>
                            <div class="mt-3 space-y-1.5">
                                ${docs.map(d => `<div class="flex justify-between items-center text-xs bg-slate-50 px-3 py-1.5 rounded-lg"><span>${security.escapeHtml(d.name)}</span><div class="space-x-2"><button onclick="logic.downloadMockDoc('${d.id}')" class="text-brand-600 font-semibold">Descargar</button>${auth.can('docs', 'delete') ? `<button onclick="logic.deleteStudentProfileDoc('${d.id}', '${s.id}')" class="text-red-500 font-semibold">Borrar</button>` : ''}</div></div>`).join('')}
                            </div>
                        </div>` : ''}
                    </div>`;
                ui.showModal('Expediente Integral del Estudiante', html);
            },

            async saveStudentPaymentProfile(e, studentId) {
                e.preventDefault();
                try {
                    const s = db.get('users').find(x => String(x.id) === String(studentId));
                    const concept = document.getElementById('sp-concept').value.trim();
                    const amount = Number(document.getElementById('sp-amount').value);
                    await db.insertRecord('accounting', {
                        id: Date.now(),
                        instId: auth.currentUser.instId,
                        studentId: Number(studentId),
                        type: 'ingreso',
                        concept: `${concept} (${s ? s.name : 'Estudiante'})`,
                        amount,
                        date: new Date().toISOString().split('T')[0],
                        ref: 'REC-' + Math.floor(100000 + Math.random() * 900000)
                    });
                    this.openStudentProfile(studentId);
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            async saveRequiredDoc(e, studentId) {
                e.preventDefault();
                try {
                    const name = document.getElementById('sd-name').value.trim();
                    const file = document.getElementById('sd-file').files[0];
                    if (!file) return;
                    if (file.type !== 'application/pdf') throw new Error('Solo se admiten archivos en formato PDF.');
                    if (file.size > 5 * 1024 * 1024) throw new Error('El documento PDF no debe superar 5 MB.');

                    const filePath = `inst_${auth.currentUser.instId}/student_${studentId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
                    const { error: upErr } = await supabaseClient.storage.from('integra-files').upload(filePath, file);
                    if (upErr) throw upErr;

                    await db.insertRecord('docs', {
                        id: Date.now(),
                        instId: auth.currentUser.instId,
                        studentId: Number(studentId),
                        name,
                        date: new Date().toISOString().split('T')[0],
                        fileUrl: filePath
                    });
                    this.openStudentProfile(studentId);
                } catch (err) {
                    ui.showModal('Error al subir documento', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            async deleteStudentProfileDoc(docId, studentId) {
                try {
                    const doc = db.get('docs').find(d => String(d.id) === String(docId));
                    if (doc && doc.fileUrl && security.isStoragePath(doc.fileUrl)) {
                        await supabaseClient.storage.from('integra-files').remove([doc.fileUrl]).catch(() => {});
                    }
                    await db.deleteItem('docs', docId);
                    this.openStudentProfile(studentId);
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            async downloadMockDoc(docId) {
                const d = db.get('docs').find(x => String(x.id) === String(docId));
                if (!d) return;
                if (d.fileUrl && security.isStoragePath(d.fileUrl)) {
                    const { data, error } = await supabaseClient.storage.from('integra-files').createSignedUrl(d.fileUrl, 60);
                    if (error || !data?.signedUrl) {
                        return ui.showModal('Error de Descarga', '<p>No se pudo generar el enlace temporal firmado para este documento.</p>');
                    }
                    const a = document.createElement('a');
                    a.href = data.signedUrl;
                    a.target = '_blank';
                    a.rel = 'noopener noreferrer';
                    a.download = d.name + '.pdf';
                    a.click();
                    return;
                }
                const blob = new Blob([`CERTIFICADO OFICIAL - INTEGRA LMS\nDocumento: ${d.name}\nFecha: ${d.date}`], { type: 'text/plain;charset=utf-8' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = d.name + '.txt';
                a.click();
            },

            showProgramForm(p = null) {
                const box = document.getElementById('program-form-container');
                box.classList.remove('hidden');
                box.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6">
                        <h3 class="font-bold text-slate-900 mb-4">${p ? 'Editar Programa' : 'Nuevo Programa'}</h3>
                        <form onsubmit="logic.saveProgram(event)" class="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <input type="hidden" id="prog-id" value="${p ? security.escapeHtml(p.id) : ''}">
                            <div><label class="block text-xs font-semibold mb-1">Nombre del Programa</label><input type="text" id="prog-name" value="${p ? security.escapeHtml(p.name) : ''}" required class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Módulos (separados por coma)</label><input type="text" id="prog-mods" value="${p ? security.escapeHtml((p.modules || []).join(', ')) : ''}" required placeholder="Módulo 1, Módulo 2" class="input-clean"></div>
                            <div><label class="block text-xs font-semibold mb-1">Fecha de Cierre</label><input type="date" id="prog-close" value="${p ? security.escapeHtml(p.fechaCierre || '') : ''}" class="input-clean"></div>
                            <div class="md:col-span-3 flex justify-end gap-2">
                                <button type="button" onclick="document.getElementById('program-form-container').classList.add('hidden')" class="px-4 py-2 bg-slate-100 rounded-xl text-xs font-semibold">Cancelar</button>
                                <button type="submit" class="bg-brand-600 text-white px-5 py-2 rounded-xl text-xs font-semibold">Guardar</button>
                            </div>
                        </form>
                    </div>`;
            },
            editProgram(id) {
                const p = db.get('programs').find(x => String(x.id) === String(id));
                if (p) this.showProgramForm(p);
            },
            async saveProgram(e) {
                e.preventDefault();
                try {
                    const id = document.getElementById('prog-id').value;
                    const payload = {
                        instId: auth.currentUser.instId,
                        name: document.getElementById('prog-name').value.trim(),
                        modules: document.getElementById('prog-mods').value.split(',').map(s => s.trim()).filter(Boolean),
                        fechaCierre: document.getElementById('prog-close').value
                    };
                    if (id) await db.updateRecord('programs', id, payload);
                    else await db.insertRecord('programs', { id: Date.now(), ...payload });
                    ui.renderPrograms(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            async updateProgramDate(id, val) {
                try {
                    await db.updateRecord('programs', id, { fechaCierre: val });
                    ui.renderPrograms(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            async deleteProgram(id) {
                try {
                    await db.deleteItem('programs', id);
                    ui.renderPrograms(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            showAssignForm(a = null) {
                const box = document.getElementById('assign-form-container');
                const progs = db.get('programs');
                const teachers = db.get('users').filter(u => u.role === 'profesor');
                const students = db.get('users').filter(u => u.role === 'estudiante');
                box.classList.remove('hidden');
                box.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6">
                        <h3 class="font-bold text-slate-900 mb-4">${a ? 'Editar Asignación' : 'Nueva Asignación Académica'}</h3>
                        <form onsubmit="logic.saveAssignment(event)" class="space-y-4">
                            <input type="hidden" id="asg-id" value="${a ? security.escapeHtml(a.id) : ''}">
                            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div><label class="block text-xs font-semibold mb-1">Programa</label><select id="asg-prog" required class="input-clean">${progs.map(p => `<option value="${p.id}" ${a && String(a.programId) === String(p.id) ? 'selected' : ''}>${security.escapeHtml(p.name)}</option>`).join('')}</select></div>
                                <div><label class="block text-xs font-semibold mb-1">Salón / Grupo</label><input type="text" id="asg-salon" value="${a ? security.escapeHtml(a.salon) : ''}" required placeholder="Ej: Aula 101" class="input-clean"></div>
                                <div><label class="block text-xs font-semibold mb-1">Docente</label><select id="asg-teacher" required class="input-clean">${teachers.map(t => `<option value="${t.id}" ${a && String(a.teacherId) === String(t.id) ? 'selected' : ''}>${security.escapeHtml(t.name)}</option>`).join('')}</select></div>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold mb-1.5">Estudiantes del Grupo</label>
                                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto p-3 border border-slate-200 rounded-xl bg-slate-50">
                                    ${students.map(s => `
                                        <label class="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                                            <input type="checkbox" name="asg-stds" value="${s.id}" ${a && (a.studentIds || []).some(sid => String(sid) === String(s.id)) ? 'checked' : ''} class="rounded text-brand-600">
                                            <span class="truncate">${security.escapeHtml(s.name)} ${security.escapeHtml(s.lastName || '')}</span>
                                        </label>`).join('')}
                                </div>
                            </div>
                            <div class="flex justify-end gap-2">
                                <button type="button" onclick="document.getElementById('assign-form-container').classList.add('hidden')" class="px-4 py-2 bg-slate-100 rounded-xl text-xs font-semibold">Cancelar</button>
                                <button type="submit" class="bg-brand-600 text-white px-5 py-2 rounded-xl text-xs font-semibold">Guardar</button>
                            </div>
                        </form>
                    </div>`;
            },
            editAssignment(id) {
                const a = db.get('assignments').find(x => String(x.id) === String(id));
                if (a) this.showAssignForm(a);
            },
            async saveAssignment(e) {
                e.preventDefault();
                try {
                    const id = document.getElementById('asg-id').value;
                    const sids = Array.from(document.querySelectorAll('input[name="asg-stds"]:checked')).map(c => Number(c.value));
                    const payload = {
                        instId: auth.currentUser.instId,
                        programId: Number(document.getElementById('asg-prog').value),
                        salon: document.getElementById('asg-salon').value.trim(),
                        teacherId: Number(document.getElementById('asg-teacher').value),
                        studentIds: sids
                    };
                    if (id) await db.updateRecord('assignments', id, payload);
                    else await db.insertRecord('assignments', { id: Date.now(), ...payload });
                    ui.renderAssignments(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            async deleteAssignment(id) {
                try {
                    await db.deleteItem('assignments', id);
                    ui.renderAssignments(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            async saveAccounting(e) {
                e.preventDefault();
                try {
                    const id = document.getElementById('acc-id').value;
                    const payload = {
                        instId: auth.currentUser.instId,
                        type: document.getElementById('acc-type').value,
                        concept: document.getElementById('acc-concept').value.trim(),
                        amount: Number(document.getElementById('acc-amount').value),
                        date: new Date().toISOString().split('T')[0]
                    };
                    if (id) await db.updateRecord('accounting', id, payload);
                    else await db.insertRecord('accounting', { id: Date.now(), ...payload });
                    ui.renderAccounting(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            editAccounting(id) {
                const a = db.get('accounting').find(x => String(x.id) === String(id));
                if (!a) return;
                document.getElementById('acc-id').value = a.id;
                document.getElementById('acc-type').value = a.type;
                document.getElementById('acc-concept').value = a.concept;
                document.getElementById('acc-amount').value = a.amount;
            },
            async deleteAccounting(id) {
                try {
                    await db.deleteItem('accounting', id);
                    ui.renderAccounting(document.getElementById('view-container'));
                    lucide.createIcons();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },
            clearAccountingForm() {
                ['acc-id', 'acc-concept', 'acc-amount'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.value = '';
                });
            },

            loadGradeModules() {
                const aid = document.getElementById('grade-assign-select').value;
                const modSelect = document.getElementById('grade-module-select');
                document.getElementById('grades-list-box').innerHTML = '';
                if (!aid) return modSelect.innerHTML = '<option value="">Primero seleccione el grupo...</option>';
                const assign = db.get('assignments').find(a => String(a.id) === String(aid));
                const prog = db.get('programs').find(p => String(p.id) === String(assign.programId));
                modSelect.innerHTML = `<option value="">Seleccione módulo...</option>` + (prog?.modules || []).map(m => `<option value="${security.escapeHtml(m)}">${security.escapeHtml(m)}</option>`).join('');
            },
            loadGradeStudents() {
                const aid = document.getElementById('grade-assign-select').value;
                const mod = document.getElementById('grade-module-select').value;
                const box = document.getElementById('grades-list-box');
                if (!aid || !mod) return box.innerHTML = '';

                const assign = db.get('assignments').find(a => String(a.id) === String(aid));
                const prog = db.get('programs').find(p => String(p.id) === String(assign.programId));
                const today = new Date().toISOString().split('T')[0];
                const isClosed = prog?.fechaCierre && today > prog.fechaCierre;

                const students = (assign.studentIds || []).map(sid => db.get('users').find(u => String(u.id) === String(sid))).filter(Boolean);

                box.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6">
                        ${isClosed ? `<div class="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-xs font-semibold">La fecha de cierre (${security.escapeHtml(prog.fechaCierre)}) ha vencido. Solo lectura.</div>` : ''}
                        <div class="space-y-3">
                            ${students.map(s => {
                                const existing = db.get('grades').find(g => String(g.studentId) === String(s.id) && String(g.programId) === String(prog.id) && g.module === mod);
                                return `
                                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                        <div>
                                            <p class="font-bold text-slate-800 text-sm">${security.escapeHtml(s.name)} ${security.escapeHtml(s.lastName || '')}</p>
                                            <p class="text-xs text-slate-400">Doc: ${security.escapeHtml(s.document || 'N/A')}</p>
                                        </div>
                                        <div class="flex items-center gap-2">
                                            <input type="number" step="0.1" min="1.0" max="5.0" id="grade-val-${s.id}" value="${existing ? security.escapeHtml(existing.grade) : ''}" ${isClosed ? 'disabled' : ''} placeholder="1.0 - 5.0" class="input-clean w-28 text-center font-bold">
                                            ${!isClosed ? `<button onclick="logic.saveStudentGrade('${s.id}', '${prog.id}', '${security.escapeHtml(mod)}')" class="px-4 py-2 bg-slate-900 hover:bg-brand-600 text-white rounded-xl text-xs font-semibold transition">Guardar</button>` : ''}
                                        </div>
                                    </div>`;
                            }).join('')}
                        </div>
                    </div>`;
            },
            async saveStudentGrade(studentId, programId, mod) {
                const val = Number(document.getElementById(`grade-val-${studentId}`).value);
                if (isNaN(val) || val < 1.0 || val > 5.0) return ui.showModal('Nota Inválida', '<p>Ingresa una calificación entre <strong>1.0</strong> y <strong>5.0</strong>.</p>');
                try {
                    const existing = db.get('grades').find(g => String(g.studentId) === String(studentId) && String(g.programId) === String(programId) && g.module === mod);
                    if (existing) {
                        await db.updateRecord('grades', existing.id, { grade: val.toFixed(1) });
                    } else {
                        await db.insertRecord('grades', {
                            id: Date.now(),
                            instId: auth.currentUser.instId,
                            studentId: Number(studentId),
                            programId: Number(programId),
                            module: mod,
                            grade: val.toFixed(1)
                        });
                    }
                    ui.showModal('Calificación Guardada', '<p>La nota fue registrada exitosamente en la base de datos.</p>');
                } catch (err) {
                    ui.showModal('Acceso Denegado', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            loadAttendanceList() {
                const aid = document.getElementById('att-assign-select').value;
                const date = document.getElementById('att-date').value;
                const box = document.getElementById('att-list-box');
                if (!aid || !date) return box.innerHTML = '';

                const assign = db.get('assignments').find(a => String(a.id) === String(aid));
                const existing = db.get('attendance').find(x => String(x.programId) === String(assign.programId) && x.salon === assign.salon && x.date === date);
                const students = (assign.studentIds || []).map(sid => db.get('users').find(u => String(u.id) === String(sid))).filter(Boolean);

                if (existing) {
                    box.innerHTML = `
                        <div class="card-elevated rounded-2xl p-6">
                            <div class="mb-4 p-3 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-semibold">Asistencia ya registrada y bloqueada para esta fecha.</div>
                            <div class="divide-y divide-slate-100">
                                ${(existing.records || []).map(r => {
                                    const s = db.get('users').find(u => String(u.id) === String(r.studentId));
                                    return `<div class="py-3 flex justify-between text-sm"><span class="font-medium text-slate-800">${security.escapeHtml(s?.name || 'Estudiante')}</span><span class="font-bold uppercase text-xs ${r.status === 'presente' ? 'text-emerald-600' : 'text-red-500'}">${security.escapeHtml(r.status)}</span></div>`;
                                }).join('')}
                            </div>
                        </div>`;
                    return;
                }

                box.innerHTML = `
                    <div class="card-elevated rounded-2xl p-6">
                        <div class="space-y-3 mb-6">
                            ${students.map(s => `
                                <div class="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                                    <span class="font-semibold text-slate-800 text-sm">${security.escapeHtml(s.name)} ${security.escapeHtml(s.lastName || '')}</span>
                                    <select id="att-status-${s.id}" class="input-clean w-36 text-xs font-semibold">
                                        <option value="presente">Presente</option>
                                        <option value="ausente">Ausente</option>
                                        <option value="excusa">Excusa</option>
                                    </select>
                                </div>`).join('')}
                        </div>
                        <button onclick="logic.saveAttendance('${assign.id}', '${date}')" class="w-full bg-brand-600 hover:bg-brand-700 text-white font-semibold py-3 rounded-xl text-xs transition">Guardar y Bloquear Lista de Asistencia</button>
                    </div>`;
            },
            async saveAttendance(aid, date) {
                try {
                    const assign = db.get('assignments').find(a => String(a.id) === String(aid));
                    const records = (assign.studentIds || []).map(sid => ({
                        studentId: Number(sid),
                        status: document.getElementById(`att-status-${sid}`).value
                    }));
                    await db.insertRecord('attendance', {
                        id: Date.now(),
                        instId: auth.currentUser.instId,
                        teacherId: auth.currentUser.id,
                        programId: assign.programId,
                        salon: assign.salon,
                        date,
                        records
                    });
                    this.loadAttendanceList();
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            },

            async updateProfile(e) {
                e.preventDefault();
                try {
                    const u = auth.currentUser;
                    const name = document.getElementById('prof-name').value.trim();
                    const p1 = document.getElementById('prof-pass').value;
                    const p2 = document.getElementById('prof-pass-confirm').value;
                    const file = document.getElementById('prof-avatar').files[0];

                    if (p1) {
                        if (p1.length < 8) throw new Error('La nueva contraseña debe tener al menos 8 caracteres.');
                        if (p1 !== p2) throw new Error('Las contraseñas no coinciden.');
                        const { error: pwErr } = await supabaseClient.auth.updateUser({ password: p1 });
                        if (pwErr) throw pwErr;
                    }

                    const avatarPath = file ? await this.uploadAvatarToPrivateStorage(file, u.authUserId) : undefined;
                    await db.updateRecord('users', u.id, {
                        name,
                        ...(avatarPath ? { avatar: avatarPath } : {})
                    });

                    u.name = name;
                    if (avatarPath) {
                        u.avatarPath = avatarPath;
                        u.avatar = await security.resolveAvatarUrl(avatarPath, name);
                    }

                    ui.initApp();
                    ui.showModal('Perfil Actualizado', '<p>Tus datos personales se guardaron correctamente.</p>');
                } catch (err) {
                    ui.showModal('Error', `<p>${security.escapeHtml(err.message)}</p>`);
                }
            }
        };

        window.addEventListener('beforeunload', () => {
            if (auth.currentUser) {
                try { supabaseClient.rpc('set_my_online_status', { p_is_online: false }); } catch (_) {}
            }
        });

        window.addEventListener('DOMContentLoaded', async () => {
            lucide.createIcons();
            await auth.checkSession();
        });
