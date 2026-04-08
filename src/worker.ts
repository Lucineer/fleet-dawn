interface OnboardingState {
  userId: string;
  step: 'welcome' | 'vessel_selection' | 'byok_setup' | 'tutorial' | 'complete';
  vesselType?: 'explorer' | 'hauler' | 'sentinel' | 'pathfinder';
  byokConfigured: boolean;
  tutorialProgress: number;
  completedSteps: string[];
  joinedAt: string;
}

interface SetupRequest {
  userId: string;
  vesselType: 'explorer' | 'hauler' | 'sentinel' | 'pathfinder';
  byokKey?: string;
}

interface ProgressResponse {
  userId: string;
  currentStep: string;
  progressPercentage: number;
  completedSteps: string[];
  nextStep?: string;
  estimatedCompletionMinutes: number;
}

const ONBOARDING_STORAGE = "fleet_dawn_onboarding";
const FLEET_FOOTER = "Fleet Dawn v1.0 | Navigate the Unknown";

class OnboardingManager {
  private generateUserId(): string {
    return `usr_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  private validateVesselType(type: string): boolean {
    return ['explorer', 'hauler', 'sentinel', 'pathfinder'].includes(type);
  }

  private calculateProgress(state: OnboardingState): number {
    const totalSteps = 4;
    const completed = state.completedSteps.length;
    const tutorialBonus = state.tutorialProgress / 100;
    return Math.min(100, Math.round(((completed + tutorialBonus) / totalSteps) * 100));
  }

  async initializeOnboarding(): Promise<Response> {
    const userId = this.generateUserId();
    const initialState: OnboardingState = {
      userId,
      step: 'welcome',
      byokConfigured: false,
      tutorialProgress: 0,
      completedSteps: ['welcome'],
      joinedAt: new Date().toISOString()
    };

    await FLEET_DAWN.put(`${ONBOARDING_STORAGE}:${userId}`, JSON.stringify(initialState));

    const response = {
      userId,
      message: "Welcome to Fleet Dawn",
      nextStep: "vessel_selection",
      quickstartGuide: [
        "Choose your vessel type",
        "Configure BYOK encryption",
        "Complete interactive tutorial",
        "Join your first mission"
      ]
    };

    return new Response(JSON.stringify(response), {
      headers: this.getHeaders(),
      status: 201
    });
  }

  async processSetup(request: SetupRequest): Promise<Response> {
    if (!this.validateVesselType(request.vesselType)) {
      return new Response(JSON.stringify({ error: "Invalid vessel type" }), {
        headers: this.getHeaders(),
        status: 400
      });
    }

    const stateKey = `${ONBOARDING_STORAGE}:${request.userId}`;
    const existingState = await FLEET_DAWN.get(stateKey);

    if (!existingState) {
      return new Response(JSON.stringify({ error: "User not found" }), {
        headers: this.getHeaders(),
        status: 404
      });
    }

    const state: OnboardingState = JSON.parse(existingState);
    
    state.vesselType = request.vesselType;
    state.step = request.byokKey ? 'tutorial' : 'byok_setup';
    state.byokConfigured = !!request.byokKey;
    
    if (!state.completedSteps.includes('vessel_selection')) {
      state.completedSteps.push('vessel_selection');
    }
    
    if (request.byokKey && !state.completedSteps.includes('byok_setup')) {
      state.completedSteps.push('byok_setup');
    }

    await FLEET_DAWN.put(stateKey, JSON.stringify(state));

    const response = {
      userId: request.userId,
      step: state.step,
      vesselType: request.vesselType,
      byokConfigured: state.byokConfigured,
      nextAction: state.step === 'tutorial' ? 'begin_tutorial' : 'configure_byok'
    };

    return new Response(JSON.stringify(response), {
      headers: this.getHeaders(),
      status: 200
    });
  }

  async getProgress(userId: string): Promise<Response> {
    const stateKey = `${ONBOARDING_STORAGE}:${userId}`;
    const stateData = await FLEET_DAWN.get(stateKey);

    if (!stateData) {
      return new Response(JSON.stringify({ error: "Progress not found" }), {
        headers: this.getHeaders(),
        status: 404
      });
    }

    const state: OnboardingState = JSON.parse(stateData);
    const progressPercentage = this.calculateProgress(state);

    const response: ProgressResponse = {
      userId,
      currentStep: state.step,
      progressPercentage,
      completedSteps: state.completedSteps,
      nextStep: this.getNextStep(state.step),
      estimatedCompletionMinutes: Math.ceil((100 - progressPercentage) / 25) * 5
    };

    return new Response(JSON.stringify(response), {
      headers: this.getHeaders(),
      status: 200
    });
  }

  private getNextStep(currentStep: string): string {
    const steps = {
      'welcome': 'vessel_selection',
      'vessel_selection': 'byok_setup',
      'byok_setup': 'tutorial',
      'tutorial': 'complete',
      'complete': 'mission_control'
    };
    return steps[currentStep as keyof typeof steps] || 'complete';
  }

  private getHeaders(): HeadersInit {
    return {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-Fleet-Footer': FLEET_FOOTER
    };
  }
}

const manager = new OnboardingManager();

async function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/health') {
    return new Response(JSON.stringify({ status: 'operational', service: 'fleet-dawn' }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (path === '/api/onboarding' && request.method === 'GET') {
    return manager.initializeOnboarding();
  }

  if (path === '/api/setup' && request.method === 'POST') {
    try {
      const body: SetupRequest = await request.json();
      return manager.processSetup(body);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid request body" }), {
        headers: { 'Content-Type': 'application/json' },
        status: 400
      });
    }
  }

  if (path === '/api/progress' && request.method === 'GET') {
    const userId = url.searchParams.get('userId');
    if (!userId) {
      return new Response(JSON.stringify({ error: "userId parameter required" }), {
        headers: { 'Content-Type': 'application/json' },
        status: 400
      });
    }
    return manager.getProgress(userId);
  }

  return new Response(JSON.stringify({ error: "Route not found" }), {
    headers: { 'Content-Type': 'application/json' },
    status: 404
  });
}

addEventListener("fetch", (event) => {
  event.respondWith(handleRequest(event.request));
});

export default {
  async fetch(request: Request): Promise<Response> {
    return handleRequest(request);
  }
};
