    // ======================================================================
    // 90-tail.js — 语言包、面板与侧边栏注册。
    // ======================================================================

    const RB_ZH = {
      'nav.label': '报账工作台',
      'panel.title': '报账工作台',
    };
    const RB_EN = {
      'nav.label': 'Reimbursement',
      'panel.title': 'Reimbursement workbench',
    };

    function apply(ctx) {
      const problems = [];
      const attempt = (step, run) => {
        try {
          return run();
        } catch (error) {
          const message = error !== null && error !== undefined && error.message !== undefined ? String(error.message) : String(error);
          problems.push(step + ': ' + message);
          return undefined;
        }
      };

      attempt('locale', () => ctx.effect(() => ctx.locale.register(NS, { zh: RB_ZH, en: RB_EN }), 'reimbursement: dictionaries'));
      const t = attempt('locale-bind', () => ctx.locale.bind(NS)) || ((key) => key);
      const openPanel = (panelId) => {
        try {
          ctx.layout.selectPanel(panelId);
        } catch (_error) {
          /* panel selection is best-effort */
        }
      };

      attempt('main-panel', () => ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'reimbursement',
        locale: NS,
        inject: () => ({ openPanel }),
      }, RbRootPanel)));

      attempt('sidebar-entry', () => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'reimbursement',
        order: 41,
        locale: NS,
        label: () => t('nav.label'),
      }, RbNavIcon)));

      attempt('hero-entry', () => ctx.slots.inject('conversation.hero.options', () => ctx.slots.register({
        name: 'conversation.hero.options',
        id: 'reimbursement-hero',
        order: 7,
        locale: NS,
        inject: () => ({ openPanel }),
      }, RbNavEntry)));

      for (let index = 0; index < problems.length; index += 1) {
        const problem = problems[index];
        const step = problem.includes(':') ? problem.slice(0, problem.indexOf(':')) : 'unknown';
        try {
          ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'reimbursement-diag-' + step.replace(/[^a-z0-9]+/gi, '-').toLowerCase(),
            order: 94 + index,
          }, function RbDiagnostics() {
            return h('span', {
              title: problem,
              style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '11px', whiteSpace: 'nowrap' },
            }, 'Reimbursement init failed: ' + step);
          }));
        } catch (_error) {
          // 没有可上报的位置了
        }
      }
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply: apply,
    };
  },
});
