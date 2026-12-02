$('.eeo-carousel-wrap').owlCarousel({
    loop:false,
    margin:26,
    dots: true,
    nav: true,
    autoplay: false,
    smartSpeed: 1500,
    dotsEach: true,
    navText: ["<img src='../img/arrow-left.svg'>","<img src='../img/arrow-right.svg'>"],
    responsive:{
        0:{
            items:1,
            slideBy: 1,
        },
        600:{
            items:1,
            slideBy: 1,
        },
        992:{
            items:2,
            slideBy: 1,
        }
    }
});

$('.dashboard-footer-banner').owlCarousel({
    loop:false,
    margin:26,
    dots: true,
    nav: false,
    autoplay: true,
    smartSpeed: 1500,
    dotsEach: true,
    navText: ["<img src='img/arrow-left.svg'>","<img src='img/arrow-right.svg'>"],
    responsive:{
        0:{
            items:1,
            slideBy: 1,
        },
        600:{
            items:1,
            slideBy: 1,
        },
        1000:{
            items:1,
            slideBy: 1,
        }
    }
});