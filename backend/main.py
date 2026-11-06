from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.routers import users, routes, sends, follows, messages, posts, ai_coach

app = FastAPI(title="HokieSend Backend")

# Enable CORS for frontend development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include the routers
app.include_router(users.router)
app.include_router(routes.router)
app.include_router(sends.router)
app.include_router(follows.router)
app.include_router(messages.router)
app.include_router(posts.router)
app.include_router(ai_coach.router)

@app.get("/")
def root():
    return {"message": "Welcome to HokieSend API"}