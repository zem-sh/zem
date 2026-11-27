export interface ThemeDefinition {
  id: string
  name: string
  colors: {
    light: Record<string, string>
    dark: Record<string, string>
  }
}

export const themes: ThemeDefinition[] = [
  {
    id: 'default',
    name: 'Default',
    colors: {
      light: {
        '--background': 'hsl(217.9deg 20.3% 96.7%)',
        '--foreground': 'hsl(300deg 0% 3.9%)',
        '--card': 'hsl(0deg 0% 97.5%)',
        '--card-foreground': 'hsl(300deg 0% 3.9%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(300deg 0% 3.9%)',
        '--primary': 'hsl(225.3deg 84.1% 49%)',
        '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
        '--secondary': 'hsl(226.8deg 17.7% 93.6%)',
        '--secondary-foreground': 'hsl(240deg 6% 10%)',
        '--muted': 'hsl(315deg 0% 93.4%)',
        '--muted-foreground': 'hsl(300deg 0% 45.2%)',
        '--accent': 'hsl(300deg 0% 96.1%)',
        '--accent-foreground': 'hsl(330deg 0% 9.1%)',
        '--destructive': 'hsl(351.7deg 100% 40.5%)',
        '--destructive-foreground': 'hsl(351.7deg 100% 40.5%)',
        '--success': 'hsl(142deg 71% 34%)',
        '--warning': 'hsl(28.5deg 88% 42%)',
        '--border': 'hsl(0deg 0% 92.5%)',
        '--input': 'hsl(330deg 0% 89.8%)',
        '--ring': 'hsl(300deg 0% 63%)',
      },
      dark: {
        '--background': 'hsl(0, 0%, 0%)',
        '--foreground': 'hsl(0deg 0% 100%)',
        '--card': 'hsl(224.9, 0%, 6.5%)',
        '--card-foreground': 'hsl(0deg 0% 98%)',
        '--popover': 'hsl(0, 0%, 12%)',
        '--popover-foreground': 'hsl(0deg 0% 98%)',
        '--primary': 'hsl(217, 92%, 60%)',
        '--primary-foreground': 'hsl(213.8deg 96.5% 96.8%)',
        '--secondary': 'hsl(0, 0%, 4%)',
        '--secondary-foreground': 'hsl(0deg 0% 98%)',
        '--muted': 'hsl(300deg 0% 14.1%)',
        '--muted-foreground': 'hsl(240deg 0% 60.8%)',
        '--accent': 'hsl(300deg 0% 14.9%)',
        '--accent-foreground': 'hsl(270deg 0% 60.7%)',
        '--destructive': 'hsl(358.8deg 100% 69.8%)',
        '--destructive-foreground': 'hsl(0deg 0% 98%)',
        '--success': 'hsl(142deg 65% 55%)',
        '--warning': 'hsl(32deg 95% 62%)',
        '--border': 'hsl(0, 0.5%, 13.43%)',
        '--input': 'hsl(0deg 0% 100% / 15%)',
        '--ring': 'hsl(300deg 0% 45.2%)',
        '--pane': 'hsl(224.9deg 2.8% 9.1%)',
      },
    },
  },
  {
    id: 'claude',
    name: 'Claude',
    colors: {
      light: {
        '--background': 'hsl(60, 11%, 96%)',
        '--foreground': 'hsl(30deg 15% 12%)',
        '--card': 'hsl(45, 39%, 97%)',
        '--card-foreground': 'hsl(30deg 15% 12%)',
        '--pane': 'hsl(0, 0%, 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(30deg 15% 12%)',
        '--primary': 'hsl(16deg 50% 52%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(60, 12%, 97%)',
        '--secondary-foreground': 'hsl(30deg 10% 25%)',
        '--muted': 'hsl(30deg 6% 92%)',
        '--muted-foreground': 'hsl(30deg 5% 45%)',
        '--accent': 'hsl(30deg 8% 88%)',
        '--accent-foreground': 'hsl(30deg 10% 20%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(60, 4%, 84%)',
        '--input': 'hsl(30deg 6% 88%)',
        '--ring': 'hsl(16deg 50% 52%)',
      },
      dark: {
        '--background': 'hsl(30deg 8% 11%)',
        '--foreground': 'hsl(30deg 10% 88%)',
        '--card': 'hsl(30deg 6% 14%)',
        '--card-foreground': 'hsl(30deg 10% 88%)',
        '--popover': 'hsl(30deg 6% 14%)',
        '--popover-foreground': 'hsl(30deg 10% 88%)',
        '--primary': 'hsl(16deg 55% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(30deg 6% 9%)',
        '--secondary-foreground': 'hsl(30deg 8% 82%)',
        '--muted': 'hsl(30deg 4% 16%)',
        '--muted-foreground': 'hsl(30deg 5% 55%)',
        '--accent': 'hsl(30deg 5% 20%)',
        '--accent-foreground': 'hsl(30deg 8% 78%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(30deg 4% 16%)',
        '--input': 'hsl(30deg 4% 18%)',
        '--ring': 'hsl(16deg 55% 55%)',
        '--pane': 'hsl(30deg 6% 12%)',
      },
    },
  },
  {
    id: 'catppuccin',
    name: 'Catppuccin',
    colors: {
      light: {
        '--background': 'hsl(220deg 23% 95%)',
        '--foreground': 'hsl(234deg 16% 35%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(234deg 16% 35%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(234deg 16% 35%)',
        '--primary': 'hsl(266deg 85% 58%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 22% 92%)',
        '--secondary-foreground': 'hsl(234deg 16% 35%)',
        '--muted': 'hsl(220deg 23% 95%)',
        '--muted-foreground': 'hsl(233deg 10% 47%)',
        '--accent': 'hsl(223deg 16% 83%)',
        '--accent-foreground': 'hsl(234deg 16% 35%)',
        '--destructive': 'hsl(347deg 87% 44%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(223deg 16% 83%)',
        '--input': 'hsl(223deg 16% 83%)',
        '--ring': 'hsl(266deg 85% 58%)',
      },
      dark: {
        '--background': 'hsl(240deg 21% 12%)',
        '--foreground': 'hsl(226deg 64% 88%)',
        '--card': 'hsl(237deg 16% 23%)',
        '--card-foreground': 'hsl(226deg 64% 88%)',
        '--popover': 'hsl(237deg 16% 23%)',
        '--popover-foreground': 'hsl(226deg 64% 88%)',
        '--primary': 'hsl(267deg 84% 81%)',
        '--primary-foreground': 'hsl(240deg 21% 15%)',
        '--secondary': 'hsl(240deg 21% 15%)',
        '--secondary-foreground': 'hsl(226deg 64% 88%)',
        '--muted': 'hsl(234deg 13% 31%)',
        '--muted-foreground': 'hsl(228deg 24% 72%)',
        '--accent': 'hsl(237deg 16% 23%)',
        '--accent-foreground': 'hsl(226deg 64% 88%)',
        '--destructive': 'hsl(343deg 81% 75%)',
        '--destructive-foreground': 'hsl(240deg 21% 15%)',
        '--border': 'hsl(234deg 13% 21%)',
        '--input': 'hsl(234deg 13% 31%)',
        '--ring': 'hsl(267deg 84% 81%)',
        '--pane': 'hsl(240deg 21% 17%)',
      },
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    colors: {
      light: {
        '--background': 'hsl(231deg 15% 95%)',
        '--foreground': 'hsl(232deg 8% 20%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(232deg 8% 20%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(232deg 8% 20%)',
        '--primary': 'hsl(265deg 89% 78%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(231deg 12% 92%)',
        '--secondary-foreground': 'hsl(232deg 8% 20%)',
        '--muted': 'hsl(231deg 12% 90%)',
        '--muted-foreground': 'hsl(225deg 27% 51%)',
        '--accent': 'hsl(231deg 12% 88%)',
        '--accent-foreground': 'hsl(232deg 8% 20%)',
        '--destructive': 'hsl(0deg 100% 67%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(231deg 12% 85%)',
        '--input': 'hsl(231deg 12% 88%)',
        '--ring': 'hsl(265deg 89% 78%)',
      },
      dark: {
        '--background': 'hsl(231deg 15% 18%)',
        '--foreground': 'hsl(60deg 30% 96%)',
        '--card': 'hsl(232deg 14% 31%)',
        '--card-foreground': 'hsl(60deg 30% 96%)',
        '--popover': 'hsl(232deg 14% 31%)',
        '--popover-foreground': 'hsl(60deg 30% 96%)',
        '--primary': 'hsl(265deg 89% 78%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(231deg 14% 15%)',
        '--secondary-foreground': 'hsl(60deg 30% 96%)',
        '--muted': 'hsl(232deg 14% 31%)',
        '--muted-foreground': 'hsl(225deg 27% 51%)',
        '--accent': 'hsl(232deg 14% 31%)',
        '--accent-foreground': 'hsl(60deg 30% 96%)',
        '--destructive': 'hsl(0deg 100% 67%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(232deg 14% 31%)',
        '--input': 'hsl(232deg 14% 21%)',
        '--ring': 'hsl(265deg 89% 78%)',
        '--pane': 'hsl(231deg 14% 20%)',
      },
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    colors: {
      light: {
        '--background': 'hsl(210deg 20% 98%)',
        '--foreground': 'hsl(212deg 92% 16%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(212deg 92% 16%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(212deg 92% 16%)',
        '--primary': 'hsl(212deg 92% 43%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(210deg 15% 95%)',
        '--secondary-foreground': 'hsl(212deg 92% 16%)',
        '--muted': 'hsl(210deg 15% 93%)',
        '--muted-foreground': 'hsl(212deg 9% 46%)',
        '--accent': 'hsl(210deg 15% 90%)',
        '--accent-foreground': 'hsl(212deg 92% 16%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(210deg 15% 88%)',
        '--input': 'hsl(210deg 15% 90%)',
        '--ring': 'hsl(212deg 92% 43%)',
      },
      dark: {
        '--background': 'hsl(212deg 30% 5%)',
        '--foreground': 'hsl(210deg 25% 80%)',
        '--card': 'hsl(212deg 30% 10%)',
        '--card-foreground': 'hsl(210deg 25% 80%)',
        '--popover': 'hsl(212deg 30% 10%)',
        '--popover-foreground': 'hsl(210deg 25% 80%)',
        '--primary': 'hsl(212deg 92% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(212deg 35% 7%)',
        '--secondary-foreground': 'hsl(210deg 25% 80%)',
        '--muted': 'hsl(212deg 25% 14%)',
        '--muted-foreground': 'hsl(212deg 15% 55%)',
        '--accent': 'hsl(212deg 25% 16%)',
        '--accent-foreground': 'hsl(210deg 25% 80%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(212deg 25% 12%)',
        '--input': 'hsl(212deg 25% 14%)',
        '--ring': 'hsl(212deg 92% 55%)',
        '--pane': 'hsl(212deg 30% 8%)',
      },
    },
  },
  {
    id: 'vscode',
    name: 'VS Code',
    colors: {
      light: {
        '--background': 'hsl(210deg 20% 98%)',
        '--foreground': 'hsl(212deg 92% 16%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(212deg 92% 16%)',
        '--pane': 'hsl(210deg 15% 95%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(212deg 92% 16%)',
        '--primary': 'hsl(212deg 100% 40%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(210deg 15% 95%)',
        '--secondary-foreground': 'hsl(212deg 92% 16%)',
        '--muted': 'hsl(210deg 15% 93%)',
        '--muted-foreground': 'hsl(212deg 9% 46%)',
        '--accent': 'hsl(210deg 15% 90%)',
        '--accent-foreground': 'hsl(212deg 92% 16%)',
        '--destructive': 'hsl(0deg 72% 51%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(210deg 15% 88%)',
        '--input': 'hsl(210deg 15% 90%)',
        '--ring': 'hsl(212deg 100% 40%)',
      },
      dark: {
        '--background': 'hsl(220deg 30% 12%)',
        '--foreground': 'hsl(210deg 25% 80%)',
        '--card': 'hsl(220deg 25% 15%)',
        '--card-foreground': 'hsl(210deg 25% 80%)',
        '--popover': 'hsl(220deg 25% 15%)',
        '--popover-foreground': 'hsl(210deg 25% 80%)',
        '--primary': 'hsl(212deg 100% 55%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 25% 12%)',
        '--secondary-foreground': 'hsl(210deg 25% 80%)',
        '--muted': 'hsl(220deg 20% 20%)',
        '--muted-foreground': 'hsl(212deg 15% 55%)',
        '--accent': 'hsl(220deg 20% 18%)',
        '--accent-foreground': 'hsl(210deg 25% 80%)',
        '--destructive': 'hsl(0deg 65% 55%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(220deg 20% 22%)',
        '--input': 'hsl(220deg 20% 18%)',
        '--ring': 'hsl(212deg 100% 55%)',
        '--pane': 'hsl(220deg 25% 13%)',
      },
    },
  },
  {
    id: 'terminal',
    name: 'Terminal',
    colors: {
      light: {
        '--background': 'hsl(0 0% 0%)',
        '--foreground': 'hsl(135.2941 100% 50%)',
        '--card': 'hsl(0 0% 1.9608%)',
        '--card-foreground': 'hsl(135.2941 100% 50%)',
        '--popover': 'hsl(0 0% 0%)',
        '--popover-foreground': 'hsl(135.2941 100% 50%)',
        '--primary': 'hsl(135.2941 100% 50%)',
        '--primary-foreground': 'hsl(0 0% 0%)',
        '--secondary': 'hsl(120 100.0000% 11.5686%)',
        '--secondary-foreground': 'hsl(135.2941 100% 50%)',
        '--muted': 'hsl(120 100.0000% 5.0980%)',
        '--muted-foreground': 'hsl(127.1329 100% 28.0392%)',
        '--accent': 'hsl(135.2941 100% 50%)',
        '--accent-foreground': 'hsl(0 0% 0%)',
        '--destructive': 'hsl(0 100% 50%)',
        '--destructive-foreground': 'hsl(0 0% 100%)',
        '--border': 'hsl(120 100.0000% 11.5686%)',
        '--input': 'hsl(0 0% 0%)',
        '--ring': 'hsl(135.2941 100% 50%)',
        '--pane': 'hsl(0 0% 1.9608%)',
      },
      dark: {
        '--background': 'hsl(0 0% 0%)',
        '--foreground': 'hsl(135.2941 100% 50%)',
        '--card': 'hsl(0 0% 1.9608%)',
        '--card-foreground': 'hsl(135.2941 100% 50%)',
        '--popover': 'hsl(0 0% 0%)',
        '--popover-foreground': 'hsl(135.2941 100% 50%)',
        '--primary': 'hsl(135.2941 100% 50%)',
        '--primary-foreground': 'hsl(0 0% 0%)',
        '--secondary': 'hsl(120deg 91.38% 2.67%)',
        '--secondary-foreground': 'hsl(135.2941 100% 50%)',
        '--muted': 'hsl(120 100.0000% 5.0980%)',
        '--muted-foreground': 'hsl(127.1329 100% 28.0392%)',
        '--accent': 'hsl(135.2941 100% 50%)',
        '--accent-foreground': 'hsl(0 0% 0%)',
        '--destructive': 'hsl(0 100% 50%)',
        '--destructive-foreground': 'hsl(0 0% 100%)',
        '--border': 'hsl(120 100.0000% 11.5686%)',
        '--input': 'hsl(0 0% 0%)',
        '--ring': 'hsl(135.2941 100% 50%)',
        '--pane': 'hsl(0 0% 1.9608%)',
      },
    },
  },
  {
    id: 'amoled',
    name: 'AMOLED',
    colors: {
      light: {
        '--background': 'hsl(0deg 0% 0%)',
        '--foreground': 'hsl(0deg 0% 95%)',
        '--card': 'hsl(0deg 0% 6%)',
        '--card-foreground': 'hsl(0deg 0% 95%)',
        '--pane': 'hsl(0deg 0% 4%)',
        '--popover': 'hsl(0deg 0% 6%)',
        '--popover-foreground': 'hsl(0deg 0% 95%)',
        '--primary': 'hsl(217deg 92% 68%)',
        '--primary-foreground': 'hsl(0deg 0% 0%)',
        '--secondary': 'hsl(0deg 0% 10%)',
        '--secondary-foreground': 'hsl(0deg 0% 92%)',
        '--muted': 'hsl(0deg 0% 10%)',
        '--muted-foreground': 'hsl(0deg 0% 60%)',
        '--accent': 'hsl(0deg 0% 14%)',
        '--accent-foreground': 'hsl(0deg 0% 92%)',
        '--destructive': 'hsl(0deg 84% 68%)',
        '--destructive-foreground': 'hsl(0deg 0% 0%)',
        '--border': 'hsl(0deg 0% 16%)',
        '--input': 'hsl(0deg 0% 14%)',
        '--ring': 'hsl(217deg 92% 68%)',
      },
      dark: {
        '--background': 'hsl(0deg 0% 0%)',
        '--foreground': 'hsl(0deg 0% 95%)',
        '--card': 'hsl(0deg 0% 6%)',
        '--card-foreground': 'hsl(0deg 0% 95%)',
        '--pane': 'hsl(0deg 0% 4%)',
        '--popover': 'hsl(0deg 0% 6%)',
        '--popover-foreground': 'hsl(0deg 0% 95%)',
        '--primary': 'hsl(217deg 92% 68%)',
        '--primary-foreground': 'hsl(0deg 0% 0%)',
        '--secondary': 'hsl(0deg 0% 10%)',
        '--secondary-foreground': 'hsl(0deg 0% 92%)',
        '--muted': 'hsl(0deg 0% 10%)',
        '--muted-foreground': 'hsl(0deg 0% 60%)',
        '--accent': 'hsl(0deg 0% 14%)',
        '--accent-foreground': 'hsl(0deg 0% 92%)',
        '--destructive': 'hsl(0deg 84% 68%)',
        '--destructive-foreground': 'hsl(0deg 0% 0%)',
        '--border': 'hsl(0deg 0% 16%)',
        '--input': 'hsl(0deg 0% 14%)',
        '--ring': 'hsl(217deg 92% 68%)',
      },
    },
  },
  {
    id: 'one-dark-pro',
    name: 'One Dark Pro',
    colors: {
      light: {
        '--background': 'hsl(220deg 9% 98%)',
        '--foreground': 'hsl(225deg 9% 18%)',
        '--card': 'hsl(0deg 0% 100%)',
        '--card-foreground': 'hsl(225deg 9% 18%)',
        '--pane': 'hsl(0deg 0% 100%)',
        '--popover': 'hsl(0deg 0% 100%)',
        '--popover-foreground': 'hsl(225deg 9% 18%)',
        '--primary': 'hsl(219deg 89% 57%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 13% 94%)',
        '--secondary-foreground': 'hsl(225deg 9% 18%)',
        '--muted': 'hsl(220deg 13% 93%)',
        '--muted-foreground': 'hsl(224deg 7% 44%)',
        '--accent': 'hsl(220deg 13% 90%)',
        '--accent-foreground': 'hsl(225deg 9% 18%)',
        '--destructive': 'hsl(4deg 71% 54%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(220deg 13% 88%)',
        '--input': 'hsl(220deg 13% 89%)',
        '--ring': 'hsl(219deg 89% 57%)',
      },
      dark: {
        '--background': 'hsl(215deg 12% 15%)',
        '--foreground': 'hsl(220deg 9% 75%)',
        '--card': 'hsl(215deg 12% 18%)',
        '--card-foreground': 'hsl(220deg 9% 75%)',
        '--pane': 'hsl(215deg 12% 16%)',
        '--popover': 'hsl(215deg 12% 18%)',
        '--popover-foreground': 'hsl(220deg 9% 75%)',
        '--primary': 'hsl(213deg 84% 66%)',
        '--primary-foreground': 'hsl(215deg 12% 12%)',
        '--secondary': 'hsl(215deg 11% 20%)',
        '--secondary-foreground': 'hsl(220deg 9% 75%)',
        '--muted': 'hsl(216deg 10% 25%)',
        '--muted-foreground': 'hsl(219deg 8% 56%)',
        '--accent': 'hsl(216deg 10% 26%)',
        '--accent-foreground': 'hsl(220deg 9% 78%)',
        '--destructive': 'hsl(355deg 65% 66%)',
        '--destructive-foreground': 'hsl(215deg 12% 12%)',
        '--border': 'hsl(216deg 10% 24%)',
        '--input': 'hsl(216deg 10% 25%)',
        '--ring': 'hsl(213deg 84% 66%)',
      },
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    colors: {
      light: {
        '--background': 'hsl(220deg 9% 92%)',
        '--foreground': 'hsl(222deg 47% 45%)',
        '--card': 'hsl(220deg 11% 95%)',
        '--card-foreground': 'hsl(222deg 47% 45%)',
        '--pane': 'hsl(220deg 11% 96%)',
        '--popover': 'hsl(220deg 11% 95%)',
        '--popover-foreground': 'hsl(222deg 47% 45%)',
        '--primary': 'hsl(221deg 87% 60%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(220deg 10% 88%)',
        '--secondary-foreground': 'hsl(222deg 47% 45%)',
        '--muted': 'hsl(220deg 10% 88%)',
        '--muted-foreground': 'hsl(222deg 15% 45%)',
        '--accent': 'hsl(220deg 12% 85%)',
        '--accent-foreground': 'hsl(222deg 47% 45%)',
        '--destructive': 'hsl(350deg 89% 60%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(220deg 11% 84%)',
        '--input': 'hsl(220deg 11% 86%)',
        '--ring': 'hsl(221deg 87% 60%)',
      },
      dark: {
        '--background': 'hsl(235deg 24% 12%)',
        '--foreground': 'hsl(230deg 36% 82%)',
        '--card': 'hsl(233deg 22% 15%)',
        '--card-foreground': 'hsl(230deg 36% 82%)',
        '--pane': 'hsl(233deg 24% 10%)',
        '--popover': 'hsl(233deg 22% 15%)',
        '--popover-foreground': 'hsl(230deg 36% 82%)',
        '--primary': 'hsl(217deg 89% 72%)',
        '--primary-foreground': 'hsl(235deg 24% 10%)',
        '--secondary': 'hsl(234deg 20% 16%)',
        '--secondary-foreground': 'hsl(230deg 36% 82%)',
        '--muted': 'hsl(234deg 26% 24%)',
        '--muted-foreground': 'hsl(229deg 22% 61%)',
        '--accent': 'hsl(234deg 26% 24%)',
        '--accent-foreground': 'hsl(230deg 36% 85%)',
        '--destructive': 'hsl(350deg 89% 68%)',
        '--destructive-foreground': 'hsl(235deg 24% 10%)',
        '--border': 'hsl(234deg 26% 22%)',
        '--input': 'hsl(234deg 26% 24%)',
        '--ring': 'hsl(217deg 89% 72%)',
      },
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    colors: {
      light: {
        '--background': 'hsl(219deg 28% 92%)',
        '--foreground': 'hsl(219deg 28% 20%)',
        '--card': 'hsl(219deg 28% 95%)',
        '--card-foreground': 'hsl(219deg 28% 20%)',
        '--pane': 'hsl(219deg 28% 96%)',
        '--popover': 'hsl(219deg 28% 95%)',
        '--popover-foreground': 'hsl(219deg 28% 20%)',
        '--primary': 'hsl(213deg 32% 52%)',
        '--primary-foreground': 'hsl(0deg 0% 100%)',
        '--secondary': 'hsl(219deg 20% 87%)',
        '--secondary-foreground': 'hsl(219deg 28% 20%)',
        '--muted': 'hsl(219deg 20% 87%)',
        '--muted-foreground': 'hsl(219deg 12% 42%)',
        '--accent': 'hsl(219deg 18% 83%)',
        '--accent-foreground': 'hsl(219deg 28% 20%)',
        '--destructive': 'hsl(354deg 42% 56%)',
        '--destructive-foreground': 'hsl(0deg 0% 100%)',
        '--border': 'hsl(219deg 18% 82%)',
        '--input': 'hsl(219deg 18% 84%)',
        '--ring': 'hsl(213deg 32% 52%)',
      },
      dark: {
        '--background': 'hsl(220deg 21% 21%)',
        '--foreground': 'hsl(219deg 28% 88%)',
        '--card': 'hsl(222deg 21% 24%)',
        '--card-foreground': 'hsl(219deg 28% 88%)',
        '--pane': 'hsl(220deg 21% 23%)',
        '--popover': 'hsl(222deg 21% 24%)',
        '--popover-foreground': 'hsl(219deg 28% 88%)',
        '--primary': 'hsl(193deg 43% 67%)',
        '--primary-foreground': 'hsl(220deg 21% 16%)',
        '--secondary': 'hsl(221deg 19% 27%)',
        '--secondary-foreground': 'hsl(219deg 28% 88%)',
        '--muted': 'hsl(221deg 18% 32%)',
        '--muted-foreground': 'hsl(220deg 14% 62%)',
        '--accent': 'hsl(221deg 18% 32%)',
        '--accent-foreground': 'hsl(219deg 28% 90%)',
        '--destructive': 'hsl(354deg 42% 62%)',
        '--destructive-foreground': 'hsl(220deg 21% 16%)',
        '--border': 'hsl(221deg 17% 31%)',
        '--input': 'hsl(221deg 18% 32%)',
        '--ring': 'hsl(193deg 43% 67%)',
      },
    },
  },
  {
    id: 'gruvbox',
    name: 'Gruvbox',
    colors: {
      light: {
        '--background': 'hsl(40deg 46% 90%)',
        '--foreground': 'hsl(40deg 10% 21%)',
        '--card': 'hsl(42deg 52% 93%)',
        '--card-foreground': 'hsl(40deg 10% 21%)',
        '--pane': 'hsl(42deg 52% 94%)',
        '--popover': 'hsl(42deg 52% 93%)',
        '--popover-foreground': 'hsl(40deg 10% 21%)',
        '--primary': 'hsl(173deg 48% 32%)',
        '--primary-foreground': 'hsl(40deg 46% 90%)',
        '--secondary': 'hsl(40deg 22% 85%)',
        '--secondary-foreground': 'hsl(40deg 10% 21%)',
        '--muted': 'hsl(40deg 20% 85%)',
        '--muted-foreground': 'hsl(40deg 8% 42%)',
        '--accent': 'hsl(40deg 22% 82%)',
        '--accent-foreground': 'hsl(40deg 10% 21%)',
        '--destructive': 'hsl(0deg 73% 39%)',
        '--destructive-foreground': 'hsl(40deg 46% 90%)',
        '--border': 'hsl(40deg 18% 80%)',
        '--input': 'hsl(40deg 18% 82%)',
        '--ring': 'hsl(173deg 48% 32%)',
      },
      dark: {
        '--background': 'hsl(0deg 0% 16%)',
        '--foreground': 'hsl(40deg 38% 82%)',
        '--card': 'hsl(0deg 0% 19%)',
        '--card-foreground': 'hsl(40deg 38% 82%)',
        '--pane': 'hsl(0deg 0% 17%)',
        '--popover': 'hsl(0deg 0% 19%)',
        '--popover-foreground': 'hsl(40deg 38% 82%)',
        '--primary': 'hsl(122deg 25% 60%)',
        '--primary-foreground': 'hsl(0deg 0% 16%)',
        '--secondary': 'hsl(0deg 0% 21%)',
        '--secondary-foreground': 'hsl(40deg 38% 82%)',
        '--muted': 'hsl(0deg 0% 27%)',
        '--muted-foreground': 'hsl(40deg 12% 57%)',
        '--accent': 'hsl(0deg 0% 27%)',
        '--accent-foreground': 'hsl(40deg 38% 85%)',
        '--destructive': 'hsl(5deg 88% 60%)',
        '--destructive-foreground': 'hsl(0deg 0% 16%)',
        '--border': 'hsl(0deg 0% 26%)',
        '--input': 'hsl(0deg 0% 27%)',
        '--ring': 'hsl(122deg 25% 60%)',
      },
    },
  },
  {
    id: 'solarized',
    name: 'Solarized',
    colors: {
      light: {
        '--background': 'hsl(44deg 87% 94%)',
        '--foreground': 'hsl(192deg 81% 14%)',
        '--card': 'hsl(45deg 62% 88%)',
        '--card-foreground': 'hsl(192deg 81% 14%)',
        '--pane': 'hsl(44deg 87% 96%)',
        '--popover': 'hsl(45deg 62% 88%)',
        '--popover-foreground': 'hsl(192deg 81% 14%)',
        '--primary': 'hsl(205deg 70% 45%)',
        '--primary-foreground': 'hsl(44deg 87% 94%)',
        '--secondary': 'hsl(44deg 36% 85%)',
        '--secondary-foreground': 'hsl(192deg 81% 14%)',
        '--muted': 'hsl(44deg 30% 85%)',
        '--muted-foreground': 'hsl(194deg 26% 37%)',
        '--accent': 'hsl(44deg 30% 82%)',
        '--accent-foreground': 'hsl(192deg 81% 14%)',
        '--destructive': 'hsl(1deg 82% 55%)',
        '--destructive-foreground': 'hsl(44deg 87% 94%)',
        '--border': 'hsl(44deg 26% 79%)',
        '--input': 'hsl(44deg 26% 82%)',
        '--ring': 'hsl(205deg 70% 45%)',
      },
      dark: {
        '--background': 'hsl(196deg 100% 8%)',
        '--foreground': 'hsl(180deg 28% 69%)',
        '--card': 'hsl(197deg 100% 10%)',
        '--card-foreground': 'hsl(180deg 28% 69%)',
        '--pane': 'hsl(197deg 100% 9%)',
        '--popover': 'hsl(197deg 100% 10%)',
        '--popover-foreground': 'hsl(180deg 28% 69%)',
        '--primary': 'hsl(21deg 100% 48%)',
        '--primary-foreground': 'hsl(196deg 100% 8%)',
        '--secondary': 'hsl(197deg 97% 12%)',
        '--secondary-foreground': 'hsl(180deg 28% 69%)',
        '--muted': 'hsl(197deg 82% 15%)',
        '--muted-foreground': 'hsl(181deg 15% 52%)',
        '--accent': 'hsl(197deg 82% 16%)',
        '--accent-foreground': 'hsl(180deg 28% 72%)',
        '--destructive': 'hsl(355deg 87% 51%)',
        '--destructive-foreground': 'hsl(196deg 100% 8%)',
        '--border': 'hsl(198deg 68% 15%)',
        '--input': 'hsl(197deg 82% 15%)',
        '--ring': 'hsl(21deg 100% 48%)',
      },
    },
  },
]

export const themeVariants = [
  { id: 'default', name: 'Default' },
  { id: 'claude', name: 'Claude' },
  { id: 'catppuccin', name: 'Catppuccin' },
  { id: 'dracula', name: 'Dracula' },
  { id: 'github', name: 'GitHub' },
  { id: 'vscode', name: 'VS Code' },
  { id: 'terminal', name: 'Terminal' },
  { id: 'amoled', name: 'AMOLED' },
  { id: 'one-dark-pro', name: 'One Dark Pro' },
  { id: 'tokyo-night', name: 'Tokyo Night' },
  { id: 'nord', name: 'Nord' },
  { id: 'gruvbox', name: 'Gruvbox' },
  { id: 'solarized', name: 'Solarized' },
]

/** Terminal color palette, driven from the app theme and pushed to panes. */
export interface TerminalPalette {
  background: string
  foreground: string
  cursor: string
  cursorText: string
  selectionBackground: string
  selectionForeground: string
  /** ANSI palette, indices 0-15. */
  ansi: string[]
}

const term = (
  background: string,
  foreground: string,
  cursor: string,
  cursorText: string,
  selectionBackground: string,
  selectionForeground: string,
  ansi: string[],
): TerminalPalette => ({ background, foreground, cursor, cursorText, selectionBackground, selectionForeground, ansi })

// Terminal palettes per app theme variant (formerly the pane's Ghostty theme
// catalog). The terminal pane consumes these via `--term-*` CSS variables.
export const themeVariantToTerminalPalette: Record<string, { dark: TerminalPalette; light: TerminalPalette }> = {
  default: {
    dark: term('#1d1d1d', '#8f93a2', '#ffcc00', '#0f111a', '#545e7a', '#ffffff', [
      '#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da',
      '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff',
    ]),
    light: term('#ffffff', '#383a42', '#5260a0', '#ffffff', '#d0d4db', '#383a42', [
      '#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da',
      '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff',
    ]),
  },
  claude: {
    dark: term('#001e27', '#9cc2c3', '#f34b00', '#002831', '#003748', '#7a8f8e', [
      '#002831', '#d11c24', '#6cbe6c', '#a57706', '#2176c7', '#c61c6f', '#259286', '#eae3cb',
      '#006488', '#f5163b', '#51ef84', '#b27e28', '#178ec8', '#e24d8e', '#00b39e', '#fcf4dc',
    ]),
    light: term('#3d3f41', '#d2d8d9', '#708284', '#002831', '#214283', '#d2d8d9', [
      '#25292a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9',
      '#65696a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9',
    ]),
  },
  catppuccin: {
    dark: term('#1e1e2e', '#cdd6f4', '#f5e0dc', '#1e1e2e', '#585b70', '#cdd6f4', [
      '#45475a', '#f38ba8', '#a6e3a1', '#f9e2af', '#89b4fa', '#f5c2e7', '#94e2d5', '#a6adc8',
      '#585b70', '#f37799', '#89d88b', '#ebd391', '#74a8fc', '#f2aede', '#6bd7ca', '#bac2de',
    ]),
    light: term('#eff1f5', '#4c4f69', '#dc8a78', '#eff1f5', '#acb0be', '#4c4f69', [
      '#5c5f77', '#d20f39', '#40a02b', '#df8e1d', '#1e66f5', '#ea76cb', '#179299', '#acb0be',
      '#6c6f85', '#de293e', '#49af3d', '#eea02d', '#456eff', '#fe85d8', '#2d9fa8', '#bcc0cc',
    ]),
  },
  dracula: {
    dark: term('#282a36', '#f8f8f2', '#f8f8f2', '#282a36', '#44475a', '#ffffff', [
      '#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2',
      '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff',
    ]),
    light: term('#282a36', '#f8f8f2', '#f8f8f2', '#282a36', '#44475a', '#ffffff', [
      '#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2',
      '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff',
    ]),
  },
  github: {
    dark: term('#0d1117', '#c9d1d9', '#c9d1d9', '#0d1117', '#3b4341', '#c9d1d9', [
      '#484f58', '#ff7b72', '#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#39c5cf', '#b1bac4',
      '#6e7681', '#ffa198', '#56d364', '#e3b341', '#79c0ff', '#d2a8ff', '#56d4dd', '#f0f6fc',
    ]),
    light: term('#ffffff', '#24292f', '#24292f', '#ffffff', '#c8e1ff', '#24292f', [
      '#24292f', '#cf222e', '#116329', '#4d2d00', '#0969da', '#8250df', '#1b7c83', '#6e7781',
      '#57606a', '#a40e26', '#1a7f37', '#633c01', '#218bff', '#a475f9', '#3192aa', '#24292f',
    ]),
  },
  vscode: {
    dark: term('#1e1e1e', '#cccccc', '#cccccc', '#1e1e1e', '#264f78', '#cccccc', [
      '#000000', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5',
      '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5',
    ]),
    light: term('#ffffff', '#333333', '#333333', '#ffffff', '#add6ff', '#333333', [
      '#000000', '#cd3131', '#00bc00', '#949800', '#0451a5', '#bc05bc', '#0598bc', '#555555',
      '#666666', '#cd3131', '#14ce14', '#b5ba00', '#0451a5', '#bc05bc', '#0598bc', '#a5a5a5',
    ]),
  },
  terminal: {
    dark: term('#1d1d1d', '#8f93a2', '#ffcc00', '#0f111a', '#545e7a', '#ffffff', [
      '#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da',
      '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff',
    ]),
    light: term('#ffffff', '#383a42', '#5260a0', '#ffffff', '#d0d4db', '#383a42', [
      '#0f111a', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ccd0da',
      '#464b5d', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#ffffff',
    ]),
  },
  amoled: {
    dark: term('#000000', '#ffffff', '#fefefe', '#000000', '#222222', '#cccccc', [
      '#000000', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#cccccc',
      '#404040', '#f6a9ae', '#dbf1ba', '#ffdfa6', '#b4ccff', '#ddbdf2', '#b8eaff', '#ffffff',
    ]),
    light: term('#000000', '#ffffff', '#fefefe', '#000000', '#222222', '#cccccc', [
      '#000000', '#f07178', '#c3e88d', '#ffcb6b', '#82aaff', '#c792ea', '#89ddff', '#cccccc',
      '#404040', '#f6a9ae', '#dbf1ba', '#ffdfa6', '#b4ccff', '#ddbdf2', '#b8eaff', '#ffffff',
    ]),
  },
  'one-dark-pro': {
    dark: term('#21252b', '#abb2bf', '#abb2bf', '#21252b', '#323844', '#abb2bf', [
      '#21252b', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf',
      '#767676', '#e06c75', '#98c379', '#e5c07b', '#61afef', '#c678dd', '#56b6c2', '#abb2bf',
    ]),
    light: term('#f9f9f9', '#2a2c33', '#bbbbbb', '#ffffff', '#ededed', '#2a2c33', [
      '#000000', '#de3e35', '#3f953a', '#d2b67c', '#2f5af3', '#950095', '#3f953a', '#bbbbbb',
      '#000000', '#de3e35', '#3f953a', '#d2b67c', '#2f5af3', '#a00095', '#3f953a', '#ffffff',
    ]),
  },
  'tokyo-night': {
    dark: term('#1a1b26', '#c0caf5', '#c0caf5', '#15161e', '#33467c', '#c0caf5', [
      '#15161e', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#a9b1d6',
      '#414868', '#f7768e', '#9ece6a', '#e0af68', '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5',
    ]),
    light: term('#e1e2e7', '#3760bf', '#3760bf', '#e1e2e7', '#99a7df', '#3760bf', [
      '#e9e9ed', '#f52a65', '#587539', '#8c6c3e', '#2e7de9', '#9854f1', '#007197', '#6172b0',
      '#a1a6c5', '#f52a65', '#587539', '#8c6c3e', '#2e7de9', '#9854f1', '#007197', '#3760bf',
    ]),
  },
  nord: {
    dark: term('#2e3440', '#d8dee9', '#eceff4', '#282828', '#eceff4', '#4c566a', [
      '#3b4252', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#88c0d0', '#e5e9f0',
      '#596377', '#bf616a', '#a3be8c', '#ebcb8b', '#81a1c1', '#b48ead', '#8fbcbb', '#eceff4',
    ]),
    light: term('#e5e9f0', '#414858', '#7bb3c3', '#3b4252', '#d8dee9', '#4c556a', [
      '#3b4252', '#bf616a', '#96b17f', '#c5a565', '#81a1c1', '#b48ead', '#7bb3c3', '#a5abb6',
      '#4c566a', '#bf616a', '#96b17f', '#c5a565', '#81a1c1', '#b48ead', '#82afae', '#eceff4',
    ]),
  },
  gruvbox: {
    dark: term('#282828', '#ebdbb2', '#ebdbb2', '#282828', '#665c54', '#ebdbb2', [
      '#282828', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#a89984',
      '#928374', '#fb4934', '#b8bb26', '#fabd2f', '#83a598', '#d3869b', '#8ec07c', '#ebdbb2',
    ]),
    light: term('#fbf1c7', '#3c3836', '#3c3836', '#fbf1c7', '#3c3836', '#fbf1c7', [
      '#fbf1c7', '#cc241d', '#98971a', '#d79921', '#458588', '#b16286', '#689d6a', '#7c6f64',
      '#928374', '#9d0006', '#79740e', '#b57614', '#076678', '#8f3f71', '#427b58', '#3c3836',
    ]),
  },
  solarized: {
    dark: term('#001e27', '#9cc2c3', '#f34b00', '#002831', '#003748', '#7a8f8e', [
      '#002831', '#d11c24', '#6cbe6c', '#a57706', '#2176c7', '#c61c6f', '#259286', '#eae3cb',
      '#006488', '#f5163b', '#51ef84', '#b27e28', '#178ec8', '#e24d8e', '#00b39e', '#fcf4dc',
    ]),
    light: term('#3d3f41', '#d2d8d9', '#708284', '#002831', '#214283', '#d2d8d9', [
      '#25292a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9',
      '#65696a', '#f24840', '#629655', '#b68800', '#2075c7', '#797fd4', '#15968d', '#d2d8d9',
    ]),
  },
}

/** Flatten a terminal palette into the `--term-*` CSS variables pushed to panes. */
export function terminalPaletteToVars(p: TerminalPalette): Record<string, string> {
  const vars: Record<string, string> = {
    '--term-background': p.background,
    '--term-foreground': p.foreground,
    '--term-cursor': p.cursor,
    '--term-cursor-text': p.cursorText,
    '--term-selection-background': p.selectionBackground,
    '--term-selection-foreground': p.selectionForeground,
  }
  p.ansi.forEach((c, i) => {
    vars[`--term-ansi-${i}`] = c
  })
  return vars
}

export function getThemeColors(themeId: string, mode: 'dark' | 'light'): Record<string, string> | null {
  const theme = themes.find(t => t.id === themeId)
  if (!theme) return null
  return theme.colors[mode]
}

export function applyTheme(themeId: string, mode: 'dark' | 'light'): Record<string, string> | null {
  const vars = getThemeColors(themeId, mode)
  if (!vars) return null

  const keys = Object.keys(vars) as string[]
  const existing = new Set<string>()
  for (let i = 0; i < document.documentElement.style.length; i++) {
    const name = document.documentElement.style.item(i)
    if (name && name.startsWith('--')) existing.add(name)
  }

  existing.forEach(key => {
    if (!keys.includes(key)) {
      document.documentElement.style.removeProperty(key)
    }
  })

  Object.entries(vars).forEach(([key, value]) => {
    document.documentElement.style.setProperty(key, value)
  })

  return vars
}

/**
 * Overlay user-picked color overrides on top of the active theme. Must run
 * after `applyTheme`, which clears inline variables the theme doesn't define.
 */
export function applyCustomColors(colors: Record<string, string>): void {
  for (const [key, value] of Object.entries(colors)) {
    // `--border` styles every border in the app; pane borders are configured
    // per pane (see the tiling theme), so it is never a custom color here.
    if (key.startsWith('--') && key !== '--border' && value) {
      document.documentElement.style.setProperty(key, value)
    }
  }
}
