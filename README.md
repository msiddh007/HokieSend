USEFUL COMMANDS FOR RUNNING APPLICATION:

npx expo start


# HokieSend

## Description
HokieSend is a mobile app that makes bouldering easier to learn for beginner climbers, keeps track of personal growth, and helps users become part of a supportive climbing community. Climbers have the opportunity to log their sends to keep track of their progress, while being able to view details of their progression in an organized manner. When a climber is stuck on a route, they can view videos posted by others who have completed the same climb, providing visual tips of different techniques and holds used to complete the climb. Even more, users can follow other climbers to stay in touch, view their progress, and positively engage with their videos. Our design vision is a simple, visual, beginner-friendly experience that climbers can use quickly at the wall to grow their climbing journey and network. By combining shared community knowledge and a personal progression tracker, HokieSend aims to reduce the frustration of early climbing, help beginners progress with confidence, and connect climbers who learn from one another. 

## Visuals
Depending on what you are making, it can be a good idea to include screenshots or even a video (you'll frequently see GIFs rather than actual videos). Tools like ttygif can help, but check out Asciinema for a more sophisticated method.

## Installation
What's currently going on:

backend: will hold our fastapi backend with various routes and db communication.

docker: holds our docker files that encapsulate the specific dependencies & how to upload to cloud later on.

docker-compose.yml: one-stop shop for setting up all services at once.

To test this locally, run these commands:

```
make build-base

make backend-up

docker ps
```

you now should be able to see our backend service is up and running.

## Usage
Use examples liberally, and show the expected output if you can. It's helpful to have inline the smallest example of usage that you can demonstrate, while providing links to more sophisticated examples if they are too long to reasonably include in the README.

## Support
If there are any issues with setup or bugs within the actual repository, please email any of our developers:

ryanlee05@vt.edu, rishi23@vt.edu, iparikh4@vt.edu, siddhmehta@vt.edu

## Roadmap
If you have ideas for releases in the future, it is a good idea to list them in the README.

## Contributing
State if you are open to contributions and what your requirements are for accepting them.

For people who want to make changes to your project, it's helpful to have some documentation on how to get started. Perhaps there is a script that they should run or some environment variables that they need to set. Make these steps explicit. These instructions could also be useful to your future self.

You can also document commands to lint the code or run tests. These steps help to ensure high code quality and reduce the likelihood that the changes inadvertently break something. Having instructions for running tests is especially helpful if it requires external setup, such as starting a Selenium server for testing in a browser.

## Authors and acknowledgment
Show your appreciation to those who have contributed to the project.

## License
For open source projects, say how it is licensed.

## Project status
If you have run out of energy or time for your project, put a note at the top of the README saying that development has slowed down or stopped completely. Someone may choose to fork your project or volunteer to step in as a maintainer or owner, allowing your project to keep going. You can also make an explicit request for maintainers.
