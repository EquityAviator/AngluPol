"""Generate the two data figures for the AngluPol client documentation.
Follows typesetting/charts.md: donut (hole 65%, rich legend, no on-chart labels),
horizontal bars (values labeled, grid deleted, top/right spines removed),
single color family from the cascade palette.
"""
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ACCENT = '#2a8759'
ACCENT_LIGHT = '#a9cbbb'
WARNING = '#a18347'
TEXT = '#1a1c1b'
MUTED = '#6f7873'
BORDER = '#b8cfc4'

plt.rcParams['font.family'] = 'DejaVu Sans'
plt.rcParams['text.color'] = TEXT
plt.rcParams['axes.edgecolor'] = BORDER

# ------------------------------------------------------------------
# Figure 1 - Requirement acceptance donut (Strategy C: rich legend, no labels)
# ------------------------------------------------------------------
fig, ax = plt.subplots(figsize=(6.6, 2.7), dpi=200)
values = [47, 3]
colors = [ACCENT, WARNING]
wedges, _ = ax.pie(
    values, colors=colors, startangle=90, counterclock=False,
    wedgeprops=dict(width=0.35, edgecolor='white', linewidth=2),
)
ax.set(aspect='equal')
ax.text(0, 0.08, '50', ha='center', va='center', fontsize=26, fontweight='bold', color=TEXT)
ax.text(0, -0.26, 'requirements', ha='center', va='center', fontsize=9.5, color=MUTED)
legend_labels = [
    'Fully implemented and verified  -  47 (94%)',
    'Implemented with documented limitation  -  3 (6%)',
]
leg = fig.legend(wedges, legend_labels, loc='center right', bbox_to_anchor=(0.99, 0.5),
                 frameon=False, fontsize=10, handlelength=1.0, handleheight=1.0,
                 labelspacing=1.1, borderaxespad=0)
fig.subplots_adjust(left=0.0, right=0.44, top=0.98, bottom=0.02)
fig.savefig('assets/chart_requirements.png', transparent=False, facecolor='white')
plt.close(fig)

# ------------------------------------------------------------------
# Figure 2 - Knowledge-base coverage horizontal bars (values labeled, no grid)
# ------------------------------------------------------------------
fig, ax = plt.subplots(figsize=(6.8, 2.5), dpi=200)
cats = ['CEFR levels', 'Category assignment', 'Example sentences', 'Polish translations']
vals = [85, 100, 100, 100]
bar_colors = [ACCENT_LIGHT if v < 100 else ACCENT for v in vals]
bars = ax.barh(cats, vals, color=bar_colors, height=0.58, edgecolor='none')
for spine in ('top', 'right', 'left'):
    ax.spines[spine].set_visible(False)
ax.spines['bottom'].set_color(BORDER)
ax.spines['bottom'].set_linewidth(0.8)
ax.set_xlim(0, 112)
ax.set_xticks([])
ax.tick_params(axis='y', length=0, labelsize=10.5, colors=TEXT)
for bar, v in zip(bars, vals):
    ax.text(v + 2, bar.get_y() + bar.get_height() / 2, f'{v}%',
            va='center', ha='left', fontsize=10.5, fontweight='bold',
            color=TEXT if v == 100 else MUTED)
fig.tight_layout(pad=1.2)
fig.savefig('assets/chart_coverage.png', facecolor='white')
plt.close(fig)

print('charts done')
